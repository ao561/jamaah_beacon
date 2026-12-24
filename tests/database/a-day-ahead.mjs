// Hosting up to 24 hours ahead: moving a live database to 0009, and regular jama'ahs' later days.
import { check, db, migrate, migrations, query, refusal } from './database.mjs';

for (const f of migrations.filter((f) => f < '0009')) await migrate(f);
const beacon = (h, x = {}) => ({
  salah_name: 'Asr',
  latitude: 51.5,
  longitude: -0.1,
  location_name: 'Library',
  iqamah_time: new Date(Date.now() + h * 3600e3).toISOString(),
  ...x,
});
const create = (h, x) => query('select create_prayer($1) r', [beacon(h, x)]).then((r) => r[0].r);
const resetLimits = () => db.exec('delete from private.rate_limits');
check('before: 5 h ahead refused', /next 2 hours/.test(await refusal('select create_prayer($1)', [beacon(5)])));
const old = await create(1);
const grants = () =>
  query(
    "select p.oid::regprocedure::text f, p.proacl::text a, p.prosecdef s, p.proconfig::text c from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') order by 1",
  );
const g0 = await grants();
await migrate('0009_a_day_ahead.sql');
await migrate('0009_a_day_ahead.sql');
check('applies twice', true);
const g1 = await grants();
const added = g1.filter((x) => !g0.some((y) => y.f === x.f)).map((x) => x.f);
check('only two new functions', added.length === 2, added);
check(
  'permissions unchanged elsewhere',
  g0.every((x) => JSON.stringify(x) === JSON.stringify(g1.find((y) => y.f === x.f))),
  g0.filter((x) => JSON.stringify(x) !== JSON.stringify(g1.find((y) => y.f === x.f))),
);
check('existing beacon still there', (await query('select 1 from prayers where id=$1', [old.prayer.id])).length === 1);
await resetLimits();
check('23.9 h accepted', !!(await create(23.9)).prayer.id);
check('25 h refused', /24 hours/.test(await refusal('select create_prayer($1)', [beacon(25)])));
check('past refused', !!(await refusal('select create_prayer($1)', [beacon(-1)])));
const e = await create(2);
const update = (h, t = e.host_token) =>
  refusal('select update_prayer($1,$2,$3)', [e.prayer.id, t, { iqamah_time: new Date(Date.now() + h * 3600e3).toISOString() }]);
check('edit to 20 h', (await update(20)) === null);
check('edit to 30 h refused', /24 hours/.test(await update(30)));
check('edit needs the token', /Only the host/.test(await update(3, 'nope')));
await resetLimits();
check('join a later one', (await query('select join_prayer($1) r', [e.prayer.id]))[0].r.attendee_count === 2);
// regulars: a series starting in 1 h, every day
const days = '{0,1,2,3,4,5,6}';
const reg = (h = 1) => query('select create_regular_prayer($1,$2::smallint[],$3) r', [beacon(h), days, 'UTC']).then((r) => r[0].r);
const rows = (id) =>
  query('select id,occurrence_date::text d,iqamah_time t,hidden_at h,repeat_days r from prayers where regular_id=$1 order by iqamah_time', [id]);
const mat = () => query('select private.materialize_regular_prayers() n').then((r) => r[0].n);
await db.exec("set timezone='UTC'");
const now = new Date();
const back = async (r, h) => {
  /* pretend today's already started h hours ago */ await query(
    'update regular_prayers set time_of_day=(now()-make_interval(hours=>$2))::time where id=$1',
    [r.regular_id, h],
  );
  await query('update prayers set iqamah_time=now()-make_interval(hours=>$2) where id=$1', [r.prayer.id, h]);
};
const a = await reg();
check('nothing extra yet (tomorrow is over 24 h away)', (await mat()) === 0 && (await rows(a.regular_id)).length === 1, await rows(a.regular_id));
await back(a, 0.01 > 1 ? 1 : 0);
await query("update regular_prayers set time_of_day=(now()-interval '5 minutes')::time where id=$1", [a.regular_id]);
await query("update prayers set iqamah_time=now()-interval '5 minutes' where id=$1", [a.prayer.id]);
check(
  "tomorrow's appears once today's has started",
  (await mat()) === 1 && (await mat()) === 0 && (await rows(a.regular_id)).length === 2,
  await rows(a.regular_id),
);
check('same token controls it', (await query('select private.is_host($1,$2) r', [(await rows(a.regular_id))[1].id, a.host_token]))[0].r);
check('stop works', (await query('select stop_regular_prayer($1,$2) r', [a.regular_id, a.host_token]))[0].r);
let r = await rows(a.regular_id);
check("stopping takes tomorrow's away and keeps today's", r.length === 1 && r[0].id === a.prayer.id && r[0].r === null, r);
check('and it stays away', (await mat()) === 0);
const started = async () => {
  const s = await reg();
  await query("update regular_prayers set time_of_day=(now()-interval '5 minutes')::time where id=$1", [s.regular_id]);
  await query("update prayers set iqamah_time=now()-interval '5 minutes' where id=$1", [s.prayer.id]);
  await mat();
  return s;
};
await resetLimits();
const c = await started();
const tom = (await rows(c.regular_id))[1];
check(
  "cancelling tomorrow's only",
  (await query('select cancel_prayer($1,$2) r', [tom.id, c.host_token]))[0].r && (await mat()) === 0 && (await rows(c.regular_id)).length === 1,
);
const h = await started();
const t2 = await rows(h.regular_id);
for (const d of ['device-aaaaaaaa', 'device-bbbbbbbb', 'device-cccccccc'])
  await query('select report_prayer($1,$2,$3)', [
    t2[0].id,
    d,
    (await query("select pg_get_constraintdef(oid) d from pg_constraint where conrelid='prayer_reports'::regclass and contype='c'"))
      .map((x) => x.d)
      .join()
      .match(/'(\w+)'::text/)[1],
  ]);
r = await rows(h.regular_id);
check(
  'three reports hide the later days too',
  r.every((x) => x.h),
  r,
);
check('and stop the series', (await mat()) === 0);
// accounts
const uid = '33333333-3333-4333-8333-333333333333';
await query('insert into auth.users values($1,$2)', [uid, 't@example.com']);
await query("select set_config('test.uid',$1,false)", [uid]);
await resetLimits();
const m = await started();
const own = await create(10);
check('owner recorded on the later day', (await query('select count(*)::int n from private.prayer_owners where user_id=$1', [uid]))[0].n === 3);
const mine = (await query('select my_jamaahs() r'))[0].r;
check("my jama'ahs lists them", mine.hosting.length === 3, mine.hosting.length);
await query('select delete_my_account()');
r = await rows(m.regular_id);
check('deleting the account takes later days away', r.length === 1 && r[0].id === m.prayer.id, r);
check('and the account', (await query('select 1 from auth.users')).length === 0);
await query("select set_config('test.uid','',false)");
await db.exec('set role anon');
check('the public can still read', (await query('select id from prayers')).length > 3);
check('but not call the helpers', /permission denied/.test(await refusal('select private.remove_later_days($1)', [c.regular_id])));
check(
  'or insert directly',
  /denied|policy/.test(
    await refusal("insert into prayers(salah_name,latitude,longitude,location_name,iqamah_time) values('Asr',1,1,'x',now()+interval '20 hours')"),
  ),
);
