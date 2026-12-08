import { useLanguage } from "@/lib/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { SwitchRow } from "./types";

type ConfirmProps = {
  target: SwitchRow | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function RemoveSwitchDialog({
  target,
  pending,
  onCancel,
  onConfirm,
}: ConfirmProps) {
  const { t } = useLanguage();
  return (
    <AlertDialog open={target !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("Remove switch {code}?", { code: target?.code ?? "" })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              "Switches with meter readings are archived to preserve billing history.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={onConfirm}>
            {t("Remove switch")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ClearSwitchHistoryDialog({
  target,
  pending,
  onCancel,
  onConfirm,
}: ConfirmProps) {
  const { t } = useLanguage();
  return (
    <AlertDialog open={target !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("Delete the history of {code}?", { code: target?.code ?? "" })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              "This permanently removes this switch's past history. The removal itself will be recorded.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={onConfirm}>
            {t("Delete history")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
