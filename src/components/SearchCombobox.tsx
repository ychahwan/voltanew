import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

export interface ComboOption {
  value: string;
  label: string;
  /** secondary hint shown under the label (e.g. client code) */
  hint?: string;
}

interface SearchComboboxProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ComboOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Optional controlled search input, used by bounded server-side pickers. */
  searchValue?: string;
  onSearchValueChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  /** show a clear (×) action when a value is selected */
  clearable?: boolean;
  /** extra attrs forwarded to the trigger Button (data-testid, aria-label…) */
  triggerButtonProps?: React.ComponentPropsWithoutRef<typeof Button> & {
    "data-testid"?: string;
  };
}

/**
 * Searchable select (combobox). Use anywhere a long entity list is picked:
 * client, cabinet, switch, tenant… Keying filters options instantly.
 */
export function SearchCombobox({
  value,
  onValueChange,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
  searchValue,
  onSearchValueChange,
  disabled,
  className,
  clearable = true,
  triggerButtonProps,
}: SearchComboboxProps) {
  const { t } = useLanguage();
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "h-9 w-full justify-between font-normal",
            !selected && "text-muted-foreground",
            className,
          )}
          {...triggerButtonProps}
        >
          <span className="truncate">
            {selected ? selected.label : (placeholder ?? t("Select…"))}
          </span>
          <span className="flex items-center gap-0.5">
            {selected && clearable && (
              <span
                role="button"
                tabIndex={0}
                aria-label={t("Clear selection")}
                className="rounded p-0.5 hover:bg-accent"
                onClick={(e) => {
                  e.stopPropagation();
                  onValueChange("");
                  setOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.stopPropagation();
                    onValueChange("");
                    setOpen(false);
                  }
                }}
              >
                ×
              </span>
            )}
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        collisionPadding={8}
        className="w-[var(--radix-popover-trigger-width)] p-0"
      >
        <Command>
          <CommandInput
            placeholder={searchPlaceholder ?? t("Search…")}
            value={searchValue}
            onValueChange={onSearchValueChange}
          />
          <CommandList className="max-h-64 min-h-12 overflow-y-auto">
            <CommandEmpty>{emptyText ?? t("No matches found")}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.hint ?? ""}`}
                  onSelect={() => {
                    onValueChange(o.value === value ? "" : o.value);
                    setOpen(false);
                  }}
                  className="min-w-0 gap-2"
                >
                  <Check
                    className={cn(
                      "size-4",
                      value === o.value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{o.label}</span>
                    {o.hint && (
                      <span className="truncate text-xs text-muted-foreground">
                        {o.hint}
                      </span>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
