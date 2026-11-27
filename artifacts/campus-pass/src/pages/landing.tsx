import { Link } from 'wouter';
import { ArrowRight } from 'lucide-react';
import { Brand } from '@/components/shell';
import { Eyebrow } from '@/components/kit';
import { usePageMeta } from '@/lib/campus';

export default function Landing() {
  usePageMeta('Your own ride to campus, every weekday', 'A simulated prototype of an individual, scheduled home-to-campus routine for Amman university commuters.');
  return (
    <div className="grain min-h-[100dvh]">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5">
        <Brand />
        <Link href="/operations" data-testid="link-ops" className="font-mono text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground">Operations</Link>
      </div>
      <section className="mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-10 md:grid-cols-[1.15fr_1fr] md:pt-20">
        <div className="rise">
          <Eyebrow className="text-primary">Individual rides · not shared · Amman</Eyebrow>
          <h1 className="mt-5 text-5xl font-extrabold leading-[0.92] tracking-tight md:text-7xl">
            Same route.<br />Familiar driver.<br /><span className="text-primary">Smarter price.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg text-muted-foreground">
            Campus Pass turns the daily trip to Al-Ahliyya Amman University into a routine you set once: weekdays, pickup, a hard arrival deadline, and a separate ride home.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/plan" data-testid="link-start-plan" className="group inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-primary-foreground transition-transform active:scale-95">
              Build my pass <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
            <Link href="/student" data-testid="link-start-student" className="inline-flex items-center rounded-full border border-foreground/20 px-6 py-3 font-semibold hover:bg-muted">My next ride</Link>
          </div>
        </div>
        <div className="rise self-start rounded-3xl border border-primary/15 bg-white p-6 shadow-sm" style={{ animationDelay: '120ms' }}>
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Home to AAU campus</span><span>Illustrative route · Amman</span>
          </div>
          <svg className="mt-5 w-full text-primary" viewBox="0 0 440 205" role="img" aria-label="Illustrative route from home to AAU campus">
            <path d="M40 145 C105 145 95 40 195 52 S310 165 400 82" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" className="route-draw" />
            <circle cx="40" cy="145" r="11" fill="white" stroke="currentColor" strokeWidth="5" />
            <circle cx="400" cy="82" r="11" fill="white" stroke="currentColor" strokeWidth="5" />
            <text x="16" y="178" fontSize="17" fill="currentColor">Home</text>
            <text x="310" y="55" fontSize="17" fill="currentColor">AAU campus</text>
          </svg>
          <div className="mt-4 rounded-2xl bg-background p-4">
            <div className="text-sm font-semibold">One weekly pass</div>
            <div className="mt-1 text-sm text-muted-foreground">Set the schedule once. Each ride keeps its own offer and consent.</div>
            <div className="mt-3 flex flex-wrap gap-2" aria-label="Sunday through Thursday schedule">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu'].map(day => <span key={day} className="rounded-lg border border-primary/20 px-2 py-1 text-xs font-semibold">{day}</span>)}
            </div>
          </div>
        </div>
      </section>
      <section className="border-y border-border bg-card">
        <div className="mx-auto grid max-w-6xl md:grid-cols-2">
          <div className="border-b border-border p-8 md:border-b-0 md:border-r">
            <Eyebrow>Mode 01</Eyebrow>
            <h2 className="mt-2 text-3xl font-extrabold">Campus Standard</h2>
            <p className="mt-2 text-muted-foreground">A fixed pickup minute. For students whose morning runs on a stopwatch.</p>
          </div>
          <div className="p-8">
            <Eyebrow>Mode 02</Eyebrow>
            <h2 className="mt-2 text-3xl font-extrabold">Campus Flex</h2>
            <p className="mt-2 text-muted-foreground">You explicitly accept a 10 to 20 minute pickup window. Your arrival deadline does not move by a single minute.</p>
          </div>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-16 md:grid-cols-3">
        {[
          ['Student', 'Set one weekly plan instead of starting each booking again. Check the fare and confirm each ride.'],
          ['Driver', 'Review the proposed schedule and payout. Accept only rides you can complete.'],
          ['Operations', 'Compare assignments on the same synthetic demand and approve a recommendation separately.'],
        ].map(([h, p]) => (
          <div key={h}>
            <h3 className="mt-2 text-xl font-bold">{h}</h3>
            <p className="mt-1 text-muted-foreground">{p}</p>
          </div>
        ))}
      </section>
      <footer className="mx-auto max-w-6xl px-4 pb-10 pt-8 font-mono text-[11px] text-muted-foreground">
        Independent Octagram hackathon prototype. Not affiliated with or endorsed by any university or ride company. All data simulated.
      </footer>
    </div>
  );
}
