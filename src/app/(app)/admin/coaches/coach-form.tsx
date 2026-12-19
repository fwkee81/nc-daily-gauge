"use client";

import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Combobox, type ComboboxOption } from "@/components/combobox";
import { COACH_LEVELS, NC_POSITIONS } from "@/lib/constants";
import type { CoachLevel, NcPosition } from "@/lib/types/database";
import { updateCoach, type CoachFormInput } from "./actions";
import type { CoachRow } from "./coaches-client";

interface SponsorOption {
  id: string;
  name: string;
}

interface ClubOption {
  id: string;
  name: string;
}

export function CoachForm({
  coach,
  sponsorOptions,
  clubOptions,
  onDone,
}: {
  coach: CoachRow;
  sponsorOptions: SponsorOption[];
  clubOptions: ClubOption[];
  onDone: () => void;
}) {
  const [name, setName] = useState(coach.name);
  const [contact, setContact] = useState(coach.contact);
  const [dob, setDob] = useState(coach.dob);
  const [noSponsor, setNoSponsor] = useState(!coach.sponsor_id);
  const [sponsorId, setSponsorId] = useState<string | null>(coach.sponsor_id);
  const [memberId, setMemberId] = useState(coach.member_id);
  const [level, setLevel] = useState<CoachLevel>(coach.level);
  const [ncPosition, setNcPosition] = useState<NcPosition>(coach.nc_position);
  // A name, not an id — see the comment on CoachFormInput.ncClubName. Lets
  // an admin move a coach to a brand-new club (e.g. an Internship
  // graduating to run their own) directly from this form, the same
  // "type it and Create" flow onboarding already offers.
  const [ncClubName, setNcClubName] = useState(
    clubOptions.find((c) => c.id === coach.nc_club_id)?.name ?? ""
  );
  const [clubComboOptions, setClubComboOptions] = useState<ComboboxOption[]>(() =>
    clubOptions.map((c) => ({ value: c.name, label: c.name }))
  );
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options: ComboboxOption[] = useMemo(
    () =>
      sponsorOptions
        .filter((c) => c.id !== coach.id)
        .map((c) => ({ value: c.id, label: c.name })),
    [sponsorOptions, coach.id]
  );

  function handleCreateClub(name: string) {
    setClubComboOptions((prev) => (prev.some((o) => o.value === name) ? prev : [...prev, { value: name, label: name }]));
    setNcClubName(name);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name || !contact || !dob || !memberId || !ncClubName.trim()) {
      setError("Please fill in all required fields.");
      return;
    }
    if (!noSponsor && !sponsorId) {
      setError("Please choose a sponsor, or mark as no sponsor.");
      return;
    }

    const input: CoachFormInput = {
      name,
      contact,
      dob,
      sponsorId: noSponsor ? null : sponsorId,
      memberId,
      level,
      ncPosition,
      ncClubName: ncClubName.trim(),
    };

    setIsPending(true);
    const result = await updateCoach(coach.id, input);
    setIsPending(false);

    if (result?.error) {
      setError(result.error);
      toast.error(result.error);
      return;
    }

    toast.success("Coach updated.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</p>
      )}

      <div className="space-y-1">
        <Label>Name *</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} required />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Contact *</Label>
          <Input value={contact} onChange={(e) => setContact(e.target.value)} required />
        </div>
        <div className="space-y-1">
          <Label>Date of birth *</Label>
          <Input type="date" value={dob} onChange={(e) => setDob(e.target.value)} required />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Sponsor</Label>
        {!noSponsor && (
          <Combobox
            options={options}
            value={sponsorId}
            onChange={setSponsorId}
            placeholder="Choose sponsor coach"
            searchPlaceholder="Search coaches..."
            emptyText="No coaches found."
          />
        )}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={noSponsor}
            onChange={(e) => {
              setNoSponsor(e.target.checked);
              setSponsorId(null);
            }}
          />
          No sponsor (founding coach)
        </label>
      </div>

      <div className="space-y-1">
        <Label>Member ID *</Label>
        <Input value={memberId} onChange={(e) => setMemberId(e.target.value)} required />
      </div>

      <div className="space-y-1">
        <Label>Nutrition Club *</Label>
        <Combobox
          options={clubComboOptions}
          value={ncClubName || null}
          onChange={setNcClubName}
          allowCreate
          onCreate={handleCreateClub}
          placeholder="Choose nutrition club"
          searchPlaceholder="Search or add a club..."
          emptyText="No clubs found."
        />
        <p className="text-xs text-muted-foreground">
          Don&apos;t see the club? Type its name and choose &quot;Create&quot; to add it.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label>Level *</Label>
          <Select value={level} onValueChange={(v) => setLevel(v as CoachLevel)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COACH_LEVELS.map((l) => (
                <SelectItem key={l} value={l}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>NC Position *</Label>
          <Select value={ncPosition} onValueChange={(v) => setNcPosition(v as NcPosition)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {NC_POSITIONS.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? "Saving..." : "Save changes"}
      </Button>
    </form>
  );
}
