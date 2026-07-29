"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Palette } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface BulkAssignIdentifier {
  id: string;
  imei: string | null;
  serialNumber: string | null;
}

export interface BulkAssignColorBudget {
  color: string;
  quantity: number;
}

export interface BulkImeiColorAssignment {
  identifierId: string;
  color: string;
}

interface BulkImeiColorAssignDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string;
  /** Identifiers still missing a colour */
  identifiers: BulkAssignIdentifier[];
  /** Remaining quantity still needed per colour */
  colorBudgets: BulkAssignColorBudget[];
  onConfirm: (assignments: BulkImeiColorAssignment[]) => void | Promise<void>;
  isSaving?: boolean;
}

export function BulkImeiColorAssignDialog({
  open,
  onOpenChange,
  productName,
  identifiers,
  colorBudgets,
  onConfirm,
  isSaving = false,
}: BulkImeiColorAssignDialogProps) {
  const [assignments, setAssignments] = useState<BulkImeiColorAssignment[]>([]);
  const [activeColor, setActiveColor] = useState<string>(colorBudgets[0]?.color ?? "");
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setAssignments([]);
    setActiveColor(colorBudgets[0]?.color ?? "");
    setCheckedIds(new Set());
    // colorBudgets/identifiers are freshly computed by the caller each time the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const assignedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of assignments) {
      counts[a.color] = (counts[a.color] ?? 0) + 1;
    }
    return counts;
  }, [assignments]);

  const assignedIds = useMemo(() => new Set(assignments.map((a) => a.identifierId)), [assignments]);
  const pool = useMemo(
    () => identifiers.filter((ident) => !assignedIds.has(ident.id)),
    [identifiers, assignedIds],
  );

  const remainingFor = (color: string) => {
    const budget = colorBudgets.find((b) => b.color === color)?.quantity ?? 0;
    return budget - (assignedCounts[color] ?? 0);
  };

  const activeRemaining = remainingFor(activeColor);
  const allAssigned = pool.length === 0 && identifiers.length > 0;

  const handleToggle = (identId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(identId)) {
        next.delete(identId);
      } else if (next.size < activeRemaining) {
        next.add(identId);
      }
      return next;
    });
  };

  const handleSelectColor = (color: string) => {
    setActiveColor(color);
    setCheckedIds(new Set());
  };

  const handleAssign = () => {
    if (checkedIds.size === 0) return;
    const newAssignments = Array.from(checkedIds).map((identifierId) => ({
      identifierId,
      color: activeColor,
    }));
    setAssignments((prev) => [...prev, ...newAssignments]);
    setCheckedIds(new Set());

    // Auto-advance to the next colour that still needs units.
    const nextColor = colorBudgets.find(
      (b) => b.color !== activeColor && remainingFor(b.color) > 0,
    );
    if (remainingFor(activeColor) - newAssignments.length <= 0 && nextColor) {
      setActiveColor(nextColor.color);
    }
  };

  const handleConfirm = async () => {
    if (!allAssigned) return;
    await onConfirm(assignments);
  };

  return (
    <Dialog open={open} onOpenChange={isSaving ? undefined : onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2.5 text-base">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 shrink-0">
              <Palette className="h-4 w-4 text-primary" />
            </div>
            Assign Colours to Units
          </DialogTitle>
          <DialogDescription>
            Select a colour, tick the matching IMEIs for{" "}
            <strong className="text-foreground">{productName}</strong>, then assign them as a group.
            Repeat for each colour.
          </DialogDescription>
        </DialogHeader>

        {/* Colour tabs with running counts */}
        <div className="shrink-0 flex flex-wrap gap-2 px-1">
          {colorBudgets.map((b) => {
            const assigned = assignedCounts[b.color] ?? 0;
            const isFull = assigned >= b.quantity;
            const isActive = activeColor === b.color;
            return (
              <button
                key={b.color}
                type="button"
                onClick={() => !isFull && handleSelectColor(b.color)}
                disabled={isFull}
                className={cn(
                  "text-xs px-2.5 py-1.5 rounded-md border font-medium tabular-nums transition-colors",
                  isActive && !isFull && "border-primary bg-primary/10 text-primary",
                  !isActive &&
                    isFull &&
                    "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400",
                  !isActive &&
                    !isFull &&
                    "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {b.color}: {assigned}/{b.quantity}
              </button>
            );
          })}
        </div>

        {/* Scrollable pool of unassigned identifiers */}
        <div className="overflow-y-auto flex-1 min-h-0 px-1 space-y-1 pt-1 pb-2 divide-y divide-border/60">
          {pool.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              All units have been grouped into a colour.
            </p>
          ) : (
            pool.map((ident) => {
              const label = ident.imei ?? ident.serialNumber ?? ident.id;
              const isChecked = checkedIds.has(ident.id);
              const isDisabled = !isChecked && checkedIds.size >= activeRemaining;
              return (
                <label
                  key={ident.id}
                  className={cn(
                    "flex items-center gap-3 px-2 py-2 cursor-pointer select-none",
                    isChecked ? "bg-primary/5" : isDisabled ? "opacity-40" : "hover:bg-muted/40",
                  )}
                >
                  <Checkbox
                    checked={isChecked}
                    disabled={isDisabled || activeRemaining <= 0}
                    onCheckedChange={() => handleToggle(ident.id)}
                    aria-label={`Select unit ${label}`}
                  />
                  <span className="font-mono text-sm text-foreground flex-1 truncate">{label}</span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {ident.imei ? "IMEI" : "Serial"}
                  </span>
                </label>
              );
            })
          )}
        </div>

        <DialogFooter className="shrink-0 pt-2 border-t border-border flex-col sm:flex-row gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={handleAssign}
            disabled={checkedIds.size === 0 || isSaving}
            className="sm:mr-auto"
          >
            Assign {checkedIds.size > 0 ? checkedIds.size : ""} to {activeColor || "…"}
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Skip for now
          </Button>
          <Button onClick={handleConfirm} disabled={!allAssigned || isSaving}>
            {isSaving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Save Assignments"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
