"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
}

interface ComboboxProps {
  options: ComboboxOption[];
  value: string | null;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowCreate?: boolean;
  onCreate?: (label: string) => void;
}

export function Combobox({
  options,
  value,
  onChange,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "No results found.",
  disabled,
  allowCreate,
  onCreate,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const selected = options.find((o) => o.value === value);
  const trimmedSearch = search.trim();
  // cmdk's default filter is fuzzy (subsequence match), so almost any typed
  // text scores a nonzero match against *something* in a non-trivial list —
  // e.g. "Mr Ee" fuzzy-matches "Mr Beh". That kept the list non-empty and
  // suppressed CommandEmpty (and the Create row inside it) even when no
  // option is really what the user typed. Showing Create as its own,
  // always-matching CommandItem (value === the search text itself, so it
  // can never be fuzzy-filtered out) fixes that, while still hiding it once
  // an option's label is an exact match (nothing new to create then).
  const hasExactMatch = options.some(
    (o) => o.label.trim().toLowerCase() === trimmedSearch.toLowerCase()
  );
  const showCreate = Boolean(allowCreate && trimmedSearch && !hasExactMatch);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="h-11 w-full justify-between text-base font-normal"
          />
        }
      >
        <span className="truncate">{selected ? selected.label : placeholder}</span>
        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
        <Command>
          <CommandInput
            placeholder={searchPlaceholder}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            <CommandEmpty>{showCreate ? null : emptyText}</CommandEmpty>
            {showCreate && (
              <CommandGroup>
                <CommandItem
                  value={trimmedSearch}
                  onSelect={() => {
                    onCreate?.(trimmedSearch);
                    setOpen(false);
                    setSearch("");
                  }}
                >
                  <Plus className="h-4 w-4" /> Create &quot;{trimmedSearch}&quot;
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.label}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                    setSearch("");
                  }}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4",
                      value === option.value ? "opacity-100" : "opacity-0"
                    )}
                  />
                  <div className="flex flex-col">
                    <span>{option.label}</span>
                    {option.description && (
                      <span className="text-xs text-muted-foreground">{option.description}</span>
                    )}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
