-- Extends the previous-period comparison added in 114 beyond just the daily
-- chart: Coach's Cup and the New 5/10/20/30-Day stats now also get a
-- prev_* counterpart, so every stat on the Weekly tab can show a %
-- vs-last-week badge, not just Total Cups. Avg Cups/Day's comparison is
-- derived client-side from prev_total_cups/prev_operating_days (same way
-- the current Avg Cups/Day is derived), so it needs no new column here.
-- Drop first — adding output columns isn't a signature Postgres will
-- CREATE OR REPLACE over.
drop function if exists branches_weekly_summary(date);

create or replace function branches_weekly_summary(p_date date default current_date)
returns table (
  club_id uuid,
  club_name text,
  operating_days int,
  window_start date,
  window_end date,
  total_cups bigint,
  coach_cup_total bigint,
  consumption_vp numeric,
  total_5day bigint,
  total_10day bigint,
  total_20day bigint,
  total_30day bigint,
  daily jsonb,
  prev_operating_days int,
  prev_window_start date,
  prev_window_end date,
  prev_total_cups bigint,
  prev_coach_cup_total bigint,
  prev_total_5day bigint,
  prev_total_10day bigint,
  prev_total_20day bigint,
  prev_total_30day bigint,
  prev_daily jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  with my_clubs as (
    select nc.id as club_id, nc.name as club_name
    from nc_clubs nc
    where nc.id in (select visible_club_ids(current_coach_id()))
  ),
  ranked_days as (
    select
      ci.nc_club_id as club_id,
      ci.checkin_date,
      row_number() over (partition by ci.nc_club_id order by ci.checkin_date desc) as rn
    from (
      select distinct nc_club_id, checkin_date
      from checkins
      where not voided and checkin_date <= p_date
    ) ci
    where ci.nc_club_id in (select club_id from my_clubs)
  ),
  window_days as (
    select club_id, checkin_date
    from ranked_days
    where rn <= 6
  ),
  windows as (
    select club_id, min(checkin_date) as window_start, max(checkin_date) as window_end, count(*) as operating_days
    from window_days
    group by club_id
  ),
  -- The 6 operating days right before window_days, for every prev_* stat.
  prev_window_days as (
    select club_id, checkin_date
    from ranked_days
    where rn > 6 and rn <= 12
  ),
  prev_windows as (
    select club_id, min(checkin_date) as prev_window_start, max(checkin_date) as prev_window_end, count(*) as prev_operating_days
    from prev_window_days
    group by club_id
  ),
  excluded_per_club as (
    select mc.club_id, e.customer_id, e.excluded_since
    from my_clubs mc
    cross join lateral coach_cup_exclusion_dates(mc.club_id) e
  ),
  cup_totals as (
    select
      wd.club_id,
      coalesce(sum(ci.cups), 0) as total_cups,
      coalesce(sum(ci.cups) filter (
        where cu.coach_id is not null
          and not exists (
            select 1 from excluded_per_club ec
            where ec.club_id = wd.club_id and ec.customer_id = cu.id and ci.checkin_date >= ec.excluded_since
          )
      ), 0) as coach_cup_total
    from window_days wd
    join checkins ci on ci.nc_club_id = wd.club_id and ci.checkin_date = wd.checkin_date and not ci.voided
    join customers cu on cu.id = ci.customer_id
    group by wd.club_id
  ),
  prev_cup_totals as (
    select
      wd.club_id,
      coalesce(sum(ci.cups), 0) as total_cups,
      coalesce(sum(ci.cups) filter (
        where cu.coach_id is not null
          and not exists (
            select 1 from excluded_per_club ec
            where ec.club_id = wd.club_id and ec.customer_id = cu.id and ci.checkin_date >= ec.excluded_since
          )
      ), 0) as coach_cup_total
    from prev_window_days wd
    join checkins ci on ci.nc_club_id = wd.club_id and ci.checkin_date = wd.checkin_date and not ci.voided
    join customers cu on cu.id = ci.customer_id
    group by wd.club_id
  ),
  inv_totals as (
    select
      w.club_id,
      coalesce(sum(t.quantity * p.vp), 0) as consumption_vp
    from windows w
    left join inventory_transactions t
      on t.nc_club_id = w.club_id and t.direction = 'out' and not t.voided and t.customer_id is null
      and t.txn_date between w.window_start and w.window_end
    left join products p on p.id = t.product_id
    group by w.club_id
  ),
  daily_cup_totals as (
    select
      wd.club_id,
      wd.checkin_date,
      coalesce(sum(ci.cups), 0) as total_cups,
      coalesce(sum(ci.cups) filter (
        where cu.coach_id is not null
          and not exists (
            select 1 from excluded_per_club ec
            where ec.club_id = wd.club_id and ec.customer_id = cu.id and ci.checkin_date >= ec.excluded_since
          )
      ), 0) as coach_cup_total
    from window_days wd
    join checkins ci on ci.nc_club_id = wd.club_id and ci.checkin_date = wd.checkin_date and not ci.voided
    join customers cu on cu.id = ci.customer_id
    group by wd.club_id, wd.checkin_date
  ),
  prev_daily_cup_totals as (
    select
      wd.club_id,
      wd.checkin_date,
      coalesce(sum(ci.cups), 0) as total_cups
    from prev_window_days wd
    join checkins ci on ci.nc_club_id = wd.club_id and ci.checkin_date = wd.checkin_date and not ci.voided
    group by wd.club_id, wd.checkin_date
  ),
  daily_json as (
    select
      club_id,
      jsonb_agg(
        jsonb_build_object(
          'date', checkin_date,
          'total_cups', total_cups,
          'coach_cup_total', coach_cup_total
        )
        order by checkin_date
      ) as daily
    from daily_cup_totals
    group by club_id
  ),
  prev_daily_json as (
    select
      club_id,
      jsonb_agg(
        jsonb_build_object(
          'date', checkin_date,
          'total_cups', total_cups
        )
        order by checkin_date
      ) as daily
    from prev_daily_cup_totals
    group by club_id
  ),
  new_signups as (
    select cu.nc_club_id as club_id, cu.initial_nc_level as nc_level, count(*) as n
    from customers cu
    join windows w on w.club_id = cu.nc_club_id
    where cu.nc_club_id in (select club_id from my_clubs)
      and cu.initial_nc_level in ('5-day', '10-day', '20-day', '30-day')
      and cu.created_at::date between w.window_start and w.window_end
    group by cu.nc_club_id, cu.initial_nc_level
  ),
  renewals as (
    select cu.nc_club_id as club_id, cr.nc_level, count(*) as n
    from customer_renewals cr
    join customers cu on cu.id = cr.customer_id
    join windows w on w.club_id = cu.nc_club_id
    where cu.nc_club_id in (select club_id from my_clubs)
      and cr.nc_level in ('10-day', '20-day', '30-day')
      and cr.created_at::date between w.window_start and w.window_end
    group by cu.nc_club_id, cr.nc_level
  ),
  prev_new_signups as (
    select cu.nc_club_id as club_id, cu.initial_nc_level as nc_level, count(*) as n
    from customers cu
    join prev_windows w on w.club_id = cu.nc_club_id
    where cu.nc_club_id in (select club_id from my_clubs)
      and cu.initial_nc_level in ('5-day', '10-day', '20-day', '30-day')
      and cu.created_at::date between w.prev_window_start and w.prev_window_end
    group by cu.nc_club_id, cu.initial_nc_level
  ),
  prev_renewals as (
    select cu.nc_club_id as club_id, cr.nc_level, count(*) as n
    from customer_renewals cr
    join customers cu on cu.id = cr.customer_id
    join prev_windows w on w.club_id = cu.nc_club_id
    where cu.nc_club_id in (select club_id from my_clubs)
      and cr.nc_level in ('10-day', '20-day', '30-day')
      and cr.created_at::date between w.prev_window_start and w.prev_window_end
    group by cu.nc_club_id, cr.nc_level
  )
  select
    mc.club_id,
    mc.club_name,
    coalesce(w.operating_days, 0) as operating_days,
    w.window_start,
    w.window_end,
    coalesce(ct.total_cups, 0) as total_cups,
    coalesce(ct.coach_cup_total, 0) as coach_cup_total,
    coalesce(it.consumption_vp, 0) as consumption_vp,
    coalesce((select n from new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '5-day'), 0) as total_5day,
    coalesce((select n from new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '10-day'), 0)
      + coalesce((select n from renewals r where r.club_id = mc.club_id and r.nc_level = '10-day'), 0) as total_10day,
    coalesce((select n from new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '20-day'), 0)
      + coalesce((select n from renewals r where r.club_id = mc.club_id and r.nc_level = '20-day'), 0) as total_20day,
    coalesce((select n from new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '30-day'), 0)
      + coalesce((select n from renewals r where r.club_id = mc.club_id and r.nc_level = '30-day'), 0) as total_30day,
    coalesce(dj.daily, '[]'::jsonb) as daily,
    coalesce(pw.prev_operating_days, 0) as prev_operating_days,
    pw.prev_window_start,
    pw.prev_window_end,
    coalesce(pct.total_cups, 0) as prev_total_cups,
    coalesce(pct.coach_cup_total, 0) as prev_coach_cup_total,
    coalesce((select n from prev_new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '5-day'), 0) as prev_total_5day,
    coalesce((select n from prev_new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '10-day'), 0)
      + coalesce((select n from prev_renewals r where r.club_id = mc.club_id and r.nc_level = '10-day'), 0) as prev_total_10day,
    coalesce((select n from prev_new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '20-day'), 0)
      + coalesce((select n from prev_renewals r where r.club_id = mc.club_id and r.nc_level = '20-day'), 0) as prev_total_20day,
    coalesce((select n from prev_new_signups ns where ns.club_id = mc.club_id and ns.nc_level = '30-day'), 0)
      + coalesce((select n from prev_renewals r where r.club_id = mc.club_id and r.nc_level = '30-day'), 0) as prev_total_30day,
    coalesce(pdj.daily, '[]'::jsonb) as prev_daily
  from my_clubs mc
  left join windows w on w.club_id = mc.club_id
  left join cup_totals ct on ct.club_id = mc.club_id
  left join inv_totals it on it.club_id = mc.club_id
  left join daily_json dj on dj.club_id = mc.club_id
  left join prev_windows pw on pw.club_id = mc.club_id
  left join prev_cup_totals pct on pct.club_id = mc.club_id
  left join prev_daily_json pdj on pdj.club_id = mc.club_id
  -- Own club first, then branches ranked by Total Cups over the window
  -- (highest first).
  order by
    (mc.club_id <> (select nc_club_id from coaches where auth_user_id = auth.uid())),
    coalesce(ct.total_cups, 0) desc,
    mc.club_name;
$$;

grant execute on function branches_weekly_summary(date) to authenticated;
