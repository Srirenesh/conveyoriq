import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface WorkerPingResult {
  ok: boolean;
  service?: string;
  python_version?: string;
  platform?: string;
  freecad?: {
    available: boolean;
    executable: string | null;
  };
  error?: string;
}

function resolveWorkerScript(appPath: string): string {
  const candidates = [
    path.resolve(appPath, '..', 'backend', 'engineering', 'local_worker.py'),
    path.resolve(appPath, 'backend', 'engineering', 'local_worker.py'),
    path.resolve(process.resourcesPath || '', 'backend', 'engineering', 'local_worker.py'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function isWindowsAppAlias(filePath: string): boolean {
  return process.platform === 'win32' && /\\microsoft\\windowsapps\\/i.test(filePath);
}

function collectPythonExecutables(appPath: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const addIfExists = (candidate: string) => {
    const normalized = candidate.trim();
    if (!normalized || isWindowsAppAlias(normalized)) {
      return;
    }
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) {
      return;
    }
    if (fs.existsSync(normalized)) {
      seen.add(key);
      found.push(normalized);
    }
  };

  if (process.platform === 'win32') {
    // Prefer standard non-OneDrive Python installs first, then workspace venv, then PATH entries.
    const roots = [
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python') : '',
      'C:\\Program Files',
      'C:\\',
    ].filter(Boolean);

    for (const root of roots) {
      try {
        if (!fs.existsSync(root)) continue;
        const dirs = fs
          .readdirSync(root, { withFileTypes: true })
          .filter((d) => d.isDirectory() && /^Python3\d+$/i.test(d.name))
          .map((d) => d.name)
          .sort()
          .reverse();
        for (const dir of dirs) {
          addIfExists(path.join(root, dir, 'python.exe'));
        }
      } catch {
        // Ignore unreadable root folders
      }
    }

    addIfExists(path.resolve(appPath, '..', 'backend', '.venv', 'Scripts', 'python.exe'));
    addIfExists(path.resolve(appPath, 'backend', '.venv', 'Scripts', 'python.exe'));

    const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const dir of pathEntries) {
      addIfExists(path.join(dir, 'python.exe'));
    }
  } else {
    addIfExists(path.resolve(appPath, '..', 'backend', '.venv', 'bin', 'python'));
    addIfExists(path.resolve(appPath, 'backend', '.venv', 'bin', 'python'));
    const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const dir of pathEntries) {
      addIfExists(path.join(dir, 'python3'));
      addIfExists(path.join(dir, 'python'));
    }
  }

  return found;
}

function buildPythonCandidates(pythonExecutable: string, appPath: string): string[] {
  const configured = (pythonExecutable || '').trim();
  const isGeneric = !configured || /^(python3?|py)$/i.test(configured);
  const discovered = collectPythonExecutables(appPath);
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (exe: string) => {
    const key = process.platform === 'win32' ? exe.toLowerCase() : exe;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(exe);
    }
  };

  if (!isGeneric) {
    pushUnique(configured);
  }
  for (const exe of discovered) {
    pushUnique(exe);
  }
  if (configured) {
    pushUnique(configured);
  }
  pushUnique('python');
  if (process.platform === 'win32') {
    pushUnique('py');
  }
  return candidates;
}

interface SpawnAttemptOutcome {
  retryNext: boolean;
  result: WorkerPingResult;
}

const RETRYABLE_SPAWN_CODES = new Set(['ENOENT', 'EACCES', 'EPERM', 'UNKNOWN', 'EINVAL']);

function runWorkerWithExecutable(
  executable: string,
  scriptPath: string,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<SpawnAttemptOutcome> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(executable, [scriptPath], {
        cwd: path.dirname(scriptPath),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      const code = nodeErr?.code || 'SPAWN_ERROR';
      resolve({
        retryNext: RETRYABLE_SPAWN_CODES.has(code),
        result: { ok: false, error: `${executable}: ${nodeErr?.message || String(err)}` },
      });
      return;
    }

    let settled = false;
    const finish = (outcome: SpawnAttemptOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore kill error on already exited child
      }
      finish({
        retryNext: false,
        result: { ok: false, error: `Local Python worker timed out after ${timeoutMs / 1000}s` },
      });
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });
    child.stdin?.on('error', () => {
      // Ignore EPIPE if child terminates before consuming stdin
    });
    child.on('error', (err) => {
      const nodeErr = err as NodeJS.ErrnoException;
      const code = nodeErr?.code || '';
      finish({
        retryNext: RETRYABLE_SPAWN_CODES.has(code),
        result: { ok: false, error: `${executable}: ${err.message}` },
      });
    });
    child.on('close', (code) => {
      if (code !== 0) {
        const msg = stderr.trim() || `Worker exited with code ${code}`;
        const looksLikeMissingAlias =
          /Microsoft Store|Python was not found|No suitable Python/i.test(msg) || code === -4092 || code === 9009;
        finish({
          retryNext: looksLikeMissingAlias,
          result: { ok: false, error: msg },
        });
        return;
      }
      try {
        finish({ retryNext: false, result: JSON.parse(stdout.trim()) as WorkerPingResult });
      } catch {
        finish({
          retryNext: false,
          result: { ok: false, error: `Invalid worker JSON output: ${stdout.trim()}` },
        });
      }
    });

    try {
      child.stdin?.write(JSON.stringify(payload));
      child.stdin?.end();
    } catch {
      // Ignore synchronous stdin error; close/error handler will settle
    }
  });
}

export async function runLocalWorkerCommand(
  pythonExecutable: string,
  appPath: string,
  payload: Record<string, unknown>,
): Promise<WorkerPingResult> {
  const scriptPath = resolveWorkerScript(appPath);
  if (!fs.existsSync(scriptPath)) {
    return {
      ok: false,
      error: `Local Python worker script not found at ${scriptPath}`,
    };
  }

  const timeoutMs = payload.command === 'export_step' ? 60000 : 5000;
  const candidates = buildPythonCandidates(pythonExecutable, appPath);
  let lastError = 'No working Python executable found.';

  for (const candidate of candidates) {
    const attempt = await runWorkerWithExecutable(candidate, scriptPath, payload, timeoutMs);
    if (!attempt.retryNext) {
      return attempt.result;
    }
    if (attempt.result.error) {
      lastError = attempt.result.error;
    }
  }

  return {
    ok: false,
    error: lastError,
  };
}
