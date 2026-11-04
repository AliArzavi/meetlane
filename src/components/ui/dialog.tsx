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
  className?: string;
}

export function Dialog({ open, onOpenChange, title, description, children, className = "" }: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="od-overlay" />
        <DialogPrimitive.Content className={`od-dialog ${className}`}>
          <header className="od-dialog-heading">
            <div>
              <DialogPrimitive.Title className="od-dialog-title">{title}</DialogPrimitive.Title>
              {description ? <DialogPrimitive.Description className="od-dialog-description">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="od-sr-only">{title}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="od-icon-button" aria-label="Close dialog"><X size={19} /></DialogPrimitive.Close>
          </header>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
