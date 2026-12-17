import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { ROLE_SPECIALIZATIONS, USER_ROLES, type UserRole } from '@conveyoriq/shared';
import { Check, Pencil, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';

import { apiClient, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/stores/useAppStore';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';

const createUserSchema = z.object({
  username: z.string().min(3),
  email: z.string().email(),
  full_name: z.string().min(2),
  password: z.string().min(8),
  role: z.enum(USER_ROLES),
});

type CreateUserValues = z.infer<typeof createUserSchema>;

export function UsersPage() {
  const { user, accessToken, refreshToken, setAuth } = useAppStore();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [specChoice, setSpecChoice] = useState<string>(ROLE_SPECIALIZATIONS['Design Engineer'].options[0]);
  const [customSpec, setCustomSpec] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('Design Engineer');
  const [editSpec, setEditSpec] = useState('');

  const canManage = user?.role === 'Administrator' || user?.role === 'Management';
  const isAdmin = user?.role === 'Administrator';

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => apiClient.listUsers(),
    enabled: canManage,
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiClient.listRoles(),
    enabled: canManage,
  });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { role: 'Design Engineer' },
  });

  const selectedRole = watch('role');
  const selectedRoleSpec = ROLE_SPECIALIZATIONS[selectedRole];

  useEffect(() => {
    const opts = ROLE_SPECIALIZATIONS[selectedRole].options;
    setSpecChoice(opts[0] || '__custom__');
    setCustomSpec('');
  }, [selectedRole]);

  const createMutation = useMutation({
    mutationFn: (values: CreateUserValues) => {
      const resolvedSpec =
        specChoice === '__custom__' ? customSpec.trim() || null : specChoice || null;
      return apiClient.createUser({
        ...values,
        specialization: resolvedSpec,
        is_active: true,
      });
    },
    onSuccess: () => {
      setFormError(null);
      reset();
      setSpecChoice(ROLE_SPECIALIZATIONS['Design Engineer'].options[0]);
      setCustomSpec('');
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Failed to create user.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, role, specialization }: { id: string; role: UserRole; specialization: string }) =>
      apiClient.updateUser(id, {
        role,
        specialization: specialization.trim() || null,
      }),
    onSuccess: (updated) => {
      setFormError(null);
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ['users'] });
      if (user && updated.id === user.id && accessToken && refreshToken) {
        setAuth({ accessToken, refreshToken, user: updated });
      }
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Failed to update user specialization.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.deleteUser(id),
    onSuccess: () => {
      setFormError(null);
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Failed to delete user.');
    },
  });

  if (!canManage) {
    return (
      <Card className="p-6">
        <h1 className="text-sm font-semibold text-steel-900">Access Restricted</h1>
        <p className="mt-1 text-xs text-steel-600">
          User & RBAC management requires Administrator or Management privileges.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <h1 className="mb-3 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
            Employee Accounts & Role Specializations
          </h1>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-steel-200 bg-steel-50 text-steel-600">
                  <th className="px-2.5 py-2 font-semibold">Username</th>
                  <th className="px-2.5 py-2 font-semibold">Full Name</th>
                  <th className="px-2.5 py-2 font-semibold">Role</th>
                  <th className="px-2.5 py-2 font-semibold">Specialization</th>
                  <th className="px-2.5 py-2 font-semibold">Status</th>
                  {isAdmin && <th className="px-2.5 py-2 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-steel-200">
                {(usersQuery.data ?? []).map((u) => {
                  const isEditing = editingId === u.id;
                  const roleDefaultSpec =
                    ROLE_SPECIALIZATIONS[u.role]?.options[0] ?? 'General';
                  return (
                    <tr key={u.id} className="hover:bg-steel-50">
                      <td className="px-2.5 py-2 font-mono">{u.username}</td>
                      <td className="px-2.5 py-2 font-medium text-steel-900">{u.full_name}</td>
                      <td className="px-2.5 py-2">
                        {isEditing ? (
                          <select
                            value={editRole}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRole;
                              setEditRole(nextRole);
                              setEditSpec(ROLE_SPECIALIZATIONS[nextRole].options[0] ?? '');
                            }}
                            className="h-7 rounded border border-steel-300 bg-white px-1.5 text-xs"
                          >
                            {USER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Badge tone="blue">{u.role}</Badge>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-steel-700">
                        {isEditing ? (
                          <div className="space-y-1">
                            <select
                              value={
                                ROLE_SPECIALIZATIONS[editRole].options.includes(editSpec)
                                  ? editSpec
                                  : '__custom__'
                              }
                              onChange={(e) => {
                                if (e.target.value !== '__custom__') {
                                  setEditSpec(e.target.value);
                                }
                              }}
                              className="h-7 w-full rounded border border-steel-300 bg-white px-1.5 text-xs"
                            >
                              {ROLE_SPECIALIZATIONS[editRole].options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                              <option value="__custom__">Custom...</option>
                            </select>
                            <Input
                              value={editSpec}
                              onChange={(e) => setEditSpec(e.target.value)}
                              placeholder="Enter specialization"
                              className="h-7 text-xs"
                            />
                          </div>
                        ) : (
                          <span className="text-[11px] font-medium text-steel-800">
                            {u.specialization || roleDefaultSpec}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        <Badge tone={u.is_active ? 'green' : 'red'}>
                          {u.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </td>
                      {isAdmin && (
                        <td className="px-2.5 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            {isEditing ? (
                              <>
                                <Button
                                  size="sm"
                                  disabled={updateMutation.isPending}
                                  title="Save role & specialization"
                                  onClick={() =>
                                    updateMutation.mutate({
                                      id: u.id,
                                      role: editRole,
                                      specialization: editSpec,
                                    })
                                  }
                                >
                                  <Check className="h-3 w-3" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  title="Cancel"
                                  onClick={() => setEditingId(null)}
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                              </>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                title={`Edit role & specialization for ${u.username}`}
                                onClick={() => {
                                  setEditingId(u.id);
                                  setEditRole(u.role);
                                  setEditSpec(
                                    u.specialization ||
                                      ROLE_SPECIALIZATIONS[u.role]?.options[0] ||
                                      '',
                                  );
                                }}
                              >
                                <Pencil className="h-3 w-3" />
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={u.id === user?.id || deleteMutation.isPending}
                              title={`Delete user ${u.username}`}
                              onClick={() => {
                                if (window.confirm(`Delete user '${u.username}'?`)) {
                                  deleteMutation.mutate(u.id);
                                }
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {isAdmin && (
          <Card className="p-4">
            <h2 className="mb-3 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
              <UserPlus className="h-4 w-4 text-accent-600" />
              Create Employee Account
            </h2>
            <form
              onSubmit={handleSubmit((v) => createMutation.mutate(v))}
              className="space-y-2.5"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Username</label>
                <Input {...register('username')} placeholder="j.engineer" />
                {errors.username && <p className="text-[11px] text-red-600">{errors.username.message}</p>}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Full Name</label>
                <Input {...register('full_name')} placeholder="Jane Engineer" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Email</label>
                <Input {...register('email')} placeholder="jane@company.local" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Role</label>
                <select
                  {...register('role')}
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-sm text-steel-900"
                >
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <div className="mt-1.5 rounded border border-steel-200 bg-steel-50 p-2 text-[11px]">
                  <div className="font-medium text-steel-800">{selectedRoleSpec.summary}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selectedRoleSpec.focusAreas.map((area) => (
                      <span
                        key={area}
                        className="rounded border border-steel-200 bg-white px-1.5 py-0.5 text-[10px] text-steel-700"
                      >
                        {area}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">
                  Role Specialization
                </label>
                <select
                  value={specChoice}
                  onChange={(e) => setSpecChoice(e.target.value)}
                  className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-xs text-steel-900"
                >
                  {selectedRoleSpec.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="__custom__">Custom specialization...</option>
                </select>
                {specChoice === '__custom__' && (
                  <Input
                    value={customSpec}
                    onChange={(e) => setCustomSpec(e.target.value)}
                    placeholder="e.g. Spiral & Inclined Belt Systems"
                    className="mt-1.5"
                  />
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-steel-700">Initial Password</label>
                <Input type="password" {...register('password')} />
              </div>
              {formError && <p className="text-xs text-red-600">{formError}</p>}
              <Button type="submit" className="w-full" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Provision Account'}
              </Button>
            </form>
          </Card>
        )}
      </div>

      {/* Role Specialization & RBAC Matrix */}
      <Card className="p-4">
        <h2 className="mb-3 flex items-center gap-1.5 border-b border-steel-200 pb-2 text-sm font-semibold text-steel-900">
          <ShieldCheck className="h-4 w-4 text-accent-600" />
          Role Specializations & Permissions Directory
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(rolesQuery.data ?? []).map((role) => {
            const meta = ROLE_SPECIALIZATIONS[role.name as UserRole];
            const specs = role.specializations?.length
              ? role.specializations
              : meta?.options ?? [];
            return (
              <div key={role.id} className="rounded border border-steel-200 bg-steel-50 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-steel-900">{role.name}</span>
                  <Badge tone="blue">{role.permissions.includes('*') ? 'Full Access' : `${role.permissions.length} scopes`}</Badge>
                </div>
                <p className="mt-1 text-[11px] text-steel-600">{role.description}</p>
                {specs.length > 0 && (
                  <div className="mt-2">
                    <div className="text-[10px] font-semibold uppercase text-steel-500">
                      Specializations
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {specs.map((sp) => (
                        <span
                          key={sp}
                          className="rounded border border-steel-200 bg-white px-1.5 py-0.5 text-[10px] text-steel-800"
                        >
                          {sp}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="mt-2 flex flex-wrap gap-1 border-t border-steel-200 pt-1.5">
                  {role.permissions.map((perm) => (
                    <span
                      key={perm}
                      className="rounded bg-navy-900 px-1.5 py-0.5 font-mono text-[10px] text-steel-100"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
