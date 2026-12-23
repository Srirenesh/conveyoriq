import { ConveyorLogo } from '@/components/ui/ConveyorLogo';
import { cn } from '@/components/ui/primitives';

export function LaunchSplash({ fadingOut }: { fadingOut: boolean }) {
  return (
    <div
      role="status"
      aria-label="Launching ConveyorIQ"
      className={cn(
        'fixed inset-0 z-[100] flex flex-col items-center justify-center bg-navy-950 px-6 text-center transition-opacity duration-300',
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100',
      )}
    >
      <div className="relative flex flex-col items-center">
        {/* Precision emblem */}
        <div className="ciq-splash-glow rounded-2xl">
          <ConveyorLogo animated className="ciq-splash-icon h-20 w-20 shadow-2xl" />
        </div>

        {/* Executive wordmark entrance */}
        <div className="ciq-splash-title mt-5">
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Conveyor<span className="font-bold text-accent-400">IQ</span>
          </h1>
          <div className="ciq-splash-rule mx-auto mt-2.5 h-[2px] rounded-full bg-gradient-to-r from-transparent via-accent-500 to-transparent" />
          <p className="mt-2.5 text-[10px] font-semibold uppercase tracking-[0.26em] text-steel-400">
            Industrial Conveyor Engineering Platform
          </p>
        </div>
      </div>
    </div>
  );
}
