import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
      primary: 'bg-accent-600 text-white hover:bg-accent-700 border border-accent-700',
      secondary: 'bg-steel-800 text-white hover:bg-steel-700 border border-steel-700',
      outline: 'bg-white text-steel-800 hover:bg-steel-100 border border-steel-300',
      ghost: 'bg-transparent text-steel-700 hover:bg-steel-200/70 border border-transparent',
      danger: 'bg-red-600 text-white hover:bg-red-700 border border-red-700',
    };
    const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
      sm: 'h-7 px-2.5 text-xs',
      md: 'h-8 px-3 text-sm',
    };
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
          variants[variant],
          sizes[size],
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-8 w-full rounded border border-steel-300 bg-white px-2.5 text-sm text-steel-900 placeholder:text-steel-400 focus:border-accent-600 focus:outline-none focus:ring-1 focus:ring-accent-600 disabled:bg-steel-100',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('rounded border border-steel-300 bg-white shadow-sm', className)}>
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red';
}) {
  const tones = {
    neutral: 'bg-steel-200 text-steel-800 border-steel-300',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none',
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}
