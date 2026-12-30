-- Friendship Pass only had award/void — no way to fix a mistyped reason,
-- change the source category, or push out an expiry date (e.g. to revive
-- one that's about to go to waste, or already has). Same "not used, not
-- voided" eligibility as void_friendship_pass() — once a pass is spent or
-- voided, it's a closed historical record and shouldn't be edited; use
-- Void + a fresh Award instead for those.
create or replace function update_friendship_pass(
  p_pass_id uuid,
  p_source text,
  p_reason text,
  p_expires_at date
)
returns friendship_passes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_coach_id uuid := effective_coach_id(current_coach_id());
  v_pass friendship_passes%rowtype;
begin
  if v_coach_id is null or not is_current_coach_admin() then
    raise exception 'Only admins can edit a Friendship Pass';
  end if;
  if p_source not in ('pjs', '30day_upgrade', 'special') then
    raise exception 'Invalid Friendship Pass source';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A reason is required';
  end if;
  if p_expires_at < current_date then
    raise exception 'Expiry date must be today or later';
  end if;

  select * into v_pass from friendship_passes where id = p_pass_id for update;
  if not found or v_pass.nc_club_id <> (select nc_club_id from coaches where id = v_coach_id) then
    raise exception 'Friendship Pass not found';
  end if;
  if v_pass.voided then
    raise exception 'Cannot edit a voided Friendship Pass';
  end if;
  if v_pass.used_at is not null then
    raise exception 'Cannot edit a Friendship Pass that has already been used';
  end if;

  update friendship_passes
  set source = p_source, reason = btrim(p_reason), expires_at = p_expires_at
  where id = p_pass_id
  returning * into v_pass;

  return v_pass;
end;
$$;

grant execute on function update_friendship_pass(uuid, text, text, date) to authenticated;
