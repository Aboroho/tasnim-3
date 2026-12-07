"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { ActionState } from "@/server/errors";
import { cn } from "@/lib/utils";

type AnyActionState = ActionState<unknown>;
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
type AnyServerAction = (state: any, formData: FormData) => Promise<AnyActionState>;

export function SubmitButton({
  children,
  pendingLabel,
  ...props
}: ButtonProps & { pendingLabel?: string; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {pending ? (pendingLabel ?? "Saving…") : children}
    </Button>
  );
}

export function FormFeedback({ state, className }: { state: AnyActionState | null; className?: string }) {
  if (!state) return null;
  if (state.ok) {
    if (!state.message) return null;
    return (
      <p className={cn("flex items-start gap-1.5 text-xs text-emerald-700", className)} role="status">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span className="break-words">{state.message}</span>
      </p>
    );
  }
  return (
    <p className={cn("flex items-start gap-1.5 text-xs text-red-600", className)} role="alert">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="break-words">{state.error}</span>
    </p>
  );
}

/**
 * Thin wrapper around useActionState so server-rendered pages can use forms
 * without each one becoming a bespoke client component.
 */
export function ActionForm({
  action,
  children,
  className,
  submitLabel = "Save",
  submitVariant = "primary",
  submitSize = "md",
  hideSubmit = false,
  footer,
  feedbackPosition = "end",
  resetOnSuccess = false,
  successPath,
  formId,
}: {
  action: AnyServerAction;
  children: React.ReactNode;
  className?: string;
  submitLabel?: string;
  submitVariant?: ButtonProps["variant"];
  submitSize?: ButtonProps["size"];
  hideSubmit?: boolean;
  footer?: React.ReactNode;
  feedbackPosition?: "start" | "end";
  resetOnSuccess?: boolean;
  /** Optional path (or builder from the action payload) to navigate to on success. */
  successPath?: string | ((data: unknown) => string | null | undefined);
  formId?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const generatedId = useId();
  const ref = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (resetOnSuccess && state?.ok) ref.current?.reset();
  }, [resetOnSuccess, state]);

  useEffect(() => {
    if (!state?.ok || !successPath) return;
    const target = typeof successPath === "function" ? successPath(state.data) : successPath;
    if (target) router.push(target);
  }, [router, state, successPath]);

  return (
    <form id={formId ?? generatedId} ref={ref} action={formAction} className={cn("space-y-4", className)}>
      {feedbackPosition === "start" ? <FormFeedback state={state} /> : null}
      {children}
      {!hideSubmit || footer ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {footer}
          {!hideSubmit ? (
            <SubmitButton variant={submitVariant} size={submitSize}>
              {submitLabel}
            </SubmitButton>
          ) : null}
        </div>
      ) : null}
      {feedbackPosition === "end" ? <FormFeedback state={state} /> : null}
    </form>
  );
}
