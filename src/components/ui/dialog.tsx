"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Buttons shown in the footer bar, right-aligned (put the main action last). */
  footer?: ReactNode;
  /** Something to show on the left of the footer, e.g. a secondary link. */
  footerStart?: ReactNode;
  /** sm: short forms · md: choices · lg: settings. */
  size?: "sm" | "md" | "lg";
  /** "palette": no visible header, the content (a search field) starts at the top. */
  variant?: "default" | "palette";
  className?: string;
}

/** On open, focus the field marked data-autofocus, or else the dialog itself (not the close button). */
function focusFirstField(event: Event) {
  event.preventDefault();
  const dialog = event.currentTarget as HTMLElement;
  const field = dialog.querySelector<HTMLElement>("[data-autofocus]");
  (field ?? dialog).focus({ preventScroll: true });
}

/**
 * Every Meetlane modal: header (title, description, close), scrolling body,
 * and an optional footer bar for the actions. On phones it becomes a bottom sheet.
 */
export function Dialog({ open, onOpenChange, title, description, children, footer, footerStart, size = "sm", variant = "default", className = "" }: DialogProps) {
  const palette = variant === "palette";
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="md-overlay" />
        <DialogPrimitive.Content className={`md-dialog md-${size} ${palette ? "md-palette" : ""} ${className}`} onOpenAutoFocus={focusFirstField}>
          {palette ? <>
            <DialogPrimitive.Title className="md-sr-only">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="md-sr-only">{description ?? title}</DialogPrimitive.Description>
          </> : <header className="md-header">
            <div className="md-heading">
              <DialogPrimitive.Title className="md-title">{title}</DialogPrimitive.Title>
              {description ? <DialogPrimitive.Description className="md-description">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="md-sr-only">{title}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="md-close" aria-label="Close"><X size={18} /></DialogPrimitive.Close>
          </header>}
          <div className="md-body">{children}</div>
          {footer || footerStart ? <footer className="md-footer">
            {footerStart ? <div className="md-footer-start">{footerStart}</div> : null}
            <div className="md-footer-actions">{footer}</div>
          </footer> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Closes the dialog it sits in; use it for "Cancel" and "Done" buttons. */
export const DialogClose = DialogPrimitive.Close;
