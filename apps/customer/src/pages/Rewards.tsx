import { Bell, Check, Copy, Gift, MessageCircle, ReceiptText, Share2, ShoppingBag, Star, Users, Zap } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, useConfig, useUser } from '@shared/client';
import { PointLines } from '@shared/components/Points';
import { Empty, Field, QueryState, useAction, useMoney, useToast } from '@shared/components/ui';
import type { MyRewards, RewardRules } from '@shared/types';
import { copyText, counted, fmtDate, ordersN, pts } from '@shared/utils';
import { useRewards } from '../components/RewardStrip';
import { waitingInvite } from '../invite';

/** The stamp card: one stamp per order, a gift at the end. */
function StampCard({ c, min }: { c: NonNullable<MyRewards['card']>; min: number }) {
  const money = useMoney(); const left = c.need - c.have;
  return <div className="card" data-card={c.have}><div className="row between"><h3>بطاقة الطلبات</h3><span className="badge ok"><span dir="ltr">+{c.points.toLocaleString('en-US')}</span> نقطة</span></div><div className="muted small">بقي {ordersN(left)} لتكتمل البطاقة وتربح {pts(c.points)}</div>
    <div className="stamps" role="img" aria-label={`${c.have} من ${c.need}`}>{Array.from({ length: c.need }, (_, i) => <i key={i} className={`${i < c.have ? 'on' : ''} ${i === c.need - 1 ? 'gift' : ''}`} style={{ ['--i' as string]: i }}>{i < c.have ? <Zap size={18} fill="currentColor" /> : i === c.need - 1 ? <Gift size={18} /> : i + 1}</i>)}</div>
    {min > 0 && <div className="hint">لكل طلب تستلمه بقيمة {money(min)} أو أكثر</div>}</div>;
}
function Invite({ d, r }: { d: MyRewards; r: RewardRules }) {
  const s = useConfig().settings; const money = useMoney(); const toast = useToast(); const code = d.invite!.code; const secure = window.location.protocol === 'https:'; const link = secure ? `${window.location.origin}${import.meta.env.BASE_URL}?invite=${code}` : '';
  const text = `اطلب من ${s.platformName}${r.inviteFriend ? ` واربح ${pts(r.inviteFriend)} (خصم ${money(r.inviteFriend * r.pointValue)}) مع أول طلب` : ''}. رمز الدعوة: ${code}${link ? `\n${link}` : ''}`;
  return <div className="card col" data-invite><div className="row between"><h3>ادعُ أصدقاءك</h3><Users size={20} color="var(--brand)" /></div><div className="small">{r.invite > 0 && <>تربح <b>{pts(r.invite)}</b> عن كل صديق يستلم أول طلب{r.minGoods > 0 && ` بقيمة ${money(r.minGoods)} أو أكثر`}</>}{r.invite > 0 && r.inviteFriend > 0 && '، '}{r.inviteFriend > 0 && <>{r.invite > 0 ? 'ويربح صديقك' : 'يربح صديقك'} <b>{pts(r.inviteFriend)}</b></>}.</div>
    <button type="button" className="copy-row" onClick={async () => toast((await copyText(code)) !== false ? 'نُسخ الرمز' : 'انسخ الرمز يدوياً', 'ok')}><span className="grow"><span className="muted small">رمزك</span><b dir="ltr" data-code style={{ letterSpacing: 3 }}>{code}</b></span><Copy size={18} /></button>
    <div className="row"><a className="btn grow" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(text)}`}><MessageCircle size={18} />أرسل عبر واتساب</a>{typeof navigator.share === 'function' && <button type="button" className="btn ghost" aria-label="مشاركة" onClick={() => navigator.share({ text }).catch(() => {})}><Share2 size={18} /></button>}</div>
    {d.invite!.count > 0 && <div className="small">دعوت {counted(d.invite!.count, 'صديقاً واحداً', 'صديقين', 'أصدقاء', 'صديقاً')} وربحت {pts(d.invite!.points)}</div>}</div>;
}
function EnterCode({ done, points }: { done: () => Promise<void>; points: number }) {
  const [code, setCode] = useState(''); const { run, busy } = useAction();
  return <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', '/api/me/rewards/invite', { code }); await done(); }, 'سُجّلت الدعوة'); }}><Field label="دعاك صديق؟ اكتب رمزه" hint={points ? `تربح ${pts(points)} مع أول طلب تستلمه` : undefined}><div className="row"><input id="rw-code" aria-label="رمز الدعوة" className="input" dir="ltr" autoCapitalize="characters" maxLength={12} required value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn" disabled={busy}>تأكيد</button></div></Field></form>;
}
function How({ r }: { r: RewardRules }) {
  const money = useMoney(); const way = (icon: ReactNode, text: ReactNode, n: number) => n > 0 && <div className="row way"><span className="push-ic">{icon}</span><span className="grow">{text}</span><b className="nowrap" dir="ltr">+{n.toLocaleString('en-US')}</b></div>;
  return <div className="card"><h3 style={{ marginBottom: 6 }}>كيف تربح؟</h3>{r.earnPer > 0 && way(<ShoppingBag size={19} />, <>كل {money(r.earnPer)} من قيمة طلبك</>, 1)}{way(<Gift size={19} />, 'أول طلب تستلمه', r.welcome)}{way(<Users size={19} />, 'كل صديق تدعوه', r.invite)}{way(<Zap size={19} />, `كل ${ordersN(r.stampOrders)} تكمل البطاقة`, r.stampOrders ? r.stampPoints : 0)}{way(<Star size={19} />, 'تقييم الطلب', r.review)}
    <hr /><h3 style={{ marginBottom: 6 }}>كيف تستعملها؟</h3><ul className="small rules"><li>كل {pts(100)} تساوي خصماً بقيمة {money(100 * r.pointValue)}.</li><li>فعّل «استعمل نقاطي» في السلة عندما يصل رصيدك إلى {pts(r.minRedeem)}.</li><li>تغطي النقاط حتى {r.maxRedeemPercent}% من قيمة المنتجات، ولا تشمل التوصيل.</li>{r.minGoods > 0 && <li>هدايا أول طلب والدعوة والبطاقة لطلبات بقيمة {money(r.minGoods)} أو أكثر.</li>}{r.expireDays > 0 && <li>تبقى نقاطك ما دمت تطلب، وتنتهي بعد {r.expireDays} يوماً بلا أي طلب.</li>}</ul>
    {r.tiers.length > 1 && <><hr /><h3 style={{ marginBottom: 8 }}>المستويات</h3><div className="tiers">{r.tiers.map((t, i) => <div key={t.name} className={`tier t${i}`}><b>{t.name}</b><span className="small">{t.orders ? `من ${ordersN(t.orders)}` : 'للجميع'}</span><span className="small">{t.percent > 100 ? `نقاط أكثر ${t.percent - 100}%` : 'النقاط العادية'}</span></div>)}</div><div className="hint" style={{ marginTop: 8 }}>نحسب طلباتك المستلمة في آخر 90 يوماً</div></>}</div>;
}
export default function RewardsPage() {
  const u = useUser(); const r = useConfig().settings.rewards; const money = useMoney(); const q = useRewards(); const d = q.data; const gift = r ? r.welcome + (!u && waitingInvite() ? r.inviteFriend : 0) : 0;
  if (!r) return <Empty icon={<Gift size={40} />} text="المكافآت متوقفة حالياً"><Link className="btn" to="/">الرئيسية</Link></Empty>;
  if (u && !d) return <QueryState q={q} />;
  return <div className="col" style={{ maxWidth: 620, margin: 'auto' }}><h2>مكافآتي</h2>
    <div className="rw-hero"><div className="rw-glow" aria-hidden="true" />{d ? <><div className="row between"><span>رصيدك</span><span className={`lvl t${d.level.index}`}>{d.level.name}</span></div><div className="rw-num" data-balance={d.balance}>{Math.max(0, d.balance).toLocaleString('en-US')}<small>{pts(Math.max(0, d.balance)).replace(/^[\d,]+ /, '')}</small></div><div>خصم بقيمة <b>{money(d.value)}</b></div>
      {d.level.next && <div className="rw-next"><div className="free-line"><i style={{ width: `${Math.max(4, d.level.orders / (d.level.orders + d.level.next.left) * 100)}%` }} /></div><div className="small">بقي {ordersN(d.level.next.left)} لمستوى {d.level.next.name}: نقاط أكثر {d.level.next.percent - 100}%</div></div>}</>
      : <><div className="rw-num" style={{ fontSize: '1.7rem' }}>{gift ? `${pts(gift)} هدية` : 'اطلب واربح'}</div><div>{gift ? `خصم بقيمة ${money(gift * r.pointValue)} بعد أول طلب تستلمه` : 'نقاط على كل طلب، تستعملها خصماً على الطلب التالي'}</div><Link className="btn" style={{ marginTop: 14 }} to="/login?next=/rewards">ادخل أو أنشئ حساباً</Link></>}</div>
    {d?.guest && <div className="card notice row"><Gift size={20} /><span className="grow small">نقاطك محفوظة. أنشئ حساباً لتستعملها.</span><Link className="btn sm" to="/profile">إنشاء حساب</Link></div>}
    {d?.welcome && !d.guest && <div className="card notice row"><Gift size={20} color="var(--brand)" /><span className="grow small">هدية أول طلب: <b>{pts(d.welcome.points)}</b>{d.welcome.needsPhone ? '. أكّد رقم هاتفك لتستلمها' : r.minGoods ? ` لطلب بقيمة ${money(r.minGoods)} أو أكثر` : ''}</span>{d.welcome.needsPhone && <Link className="btn sm" to="/profile">تأكيد الرقم</Link>}</div>}
    {d?.expiresAt && d.expiresAt - Date.now() < 30 * 86_400_000 && <div className="card notice row"><Bell size={20} /><span className="small">تنتهي نقاطك في {fmtDate(d.expiresAt)}. أي طلب يجددها.</span></div>}
    {d?.card && <StampCard c={d.card} min={r.minGoods} />}{d?.invite?.code && <Invite d={d} r={r} />}{d?.canEnterCode ? <EnterCode done={q.refetch} points={r.inviteFriend} /> : d?.invited && !!d.welcome && <div className="card flat row small"><Check size={18} color="var(--ok)" />سُجّلت دعوة صديقك</div>}
    <How r={r} />{d && <div className="card"><h3 style={{ marginBottom: 6 }}>سجل النقاط</h3>{d.history.length ? <PointLines lines={d.history} /> : <Empty icon={<ReceiptText size={32} />} text="لا نقاط بعد. أول طلب تستلمه يبدأ السجل" />}</div>}
  </div>;
}
