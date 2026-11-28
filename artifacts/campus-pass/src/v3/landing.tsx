import { useState } from "react";
import { Link } from "wouter";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  ShieldCheck,
  CalendarDays,
  MapPin,
  GraduationCap,
  Sparkles,
  Wallet,
} from "lucide-react";
import { CarArt, Illustration, Seats } from "./visuals";
import { useCampusLocation } from "./account";

export default function Landing() {
  const campus = useCampusLocation();
  const [count, setCount] = useState(4);
  const [day, setDay] = useState(0);
  const [protection, setProtection] = useState(0);
  return (
    <>
      <section className="studio-hero section">
        <div className="studio-hero-content">
          <span className="eyebrow">
            <MapPin size={16} /> Amman, Jordan
          </span>
          <h1>
            Campus is
            <br /> <em>closer.</em>
          </h1>
          <p>
            Plan rides to {campus.label} and back around your class
            schedule.
          </p>
          <div className="studio-hero-actions">
            <Link href="/student" className="primary">
              Open Campus Pass
            </Link>
            <a href="#how-it-works" className="studio-hero-link">
              See how it works
            </a>
          </div>
        </div>
        <img
          className="studio-hero-photo"
          src={`${import.meta.env.BASE_URL}campus-arrival.webp`}
          alt=""
          width={1536}
          height={1024}
          fetchPriority="high"
        />
        <div className="studio-route-ticket">
          <div className="studio-ticket-icon">
            <GraduationCap size={25} />
          </div>
          <div>
            <b>{campus.label}</b>
            <small>Weekly rides · Private or Shared</small>
          </div>
        </div>
      </section>
      <div className="promise-bar section">
        <span>
          <CalendarDays size={20} />
          Planned around your week
        </span>
        <span>
          <ShieldCheck size={20} />
          Your accepted fare, protected
        </span>
        <span>
          <Wallet size={20} />
          One simple Campus Balance
        </span>
      </div>
      <section id="how-it-works" className="section week-story">
        <div className="editorial-copy">
          <span className="eyebrow">YOUR WEEKLY SCHEDULE</span>
          <h2>
            A full week.
            <br />
            One less thing <br />
            <em>to think about.</em>
          </h2>
          <p>
            Early Sunday? Late Tuesday? Build your commute around your
            timetable, with a separate pickup and return for every day.
          </p>
          <Link href="/student/plan" className="text-link">
            Make room for a better week <ArrowUpRight size={18} />
          </Link>
          <div className="small-proof">
            <Check size={16} /> Choose your days <Check size={16} /> Set your
            arrival time
          </div>
        </div>
        <div className="week-demo">
          <div className="week-demo-title">
            <span className="icon-tile">
              <CalendarDays size={23} />
            </span>
            <div>
              <b>Your campus week</b>
              <small>29 NOV — 03 DEC · DEMO WEEK</small>
            </div>
          </div>
          <div className="week-days">
            {["Sun", "Mon", "Tue", "Wed", "Thu"].map((d, i) => (
              <button
                key={d}
                aria-pressed={day === i}
                className={day === i ? "selected" : ""}
                onClick={() => setDay(i)}
              >
                <span>{d}</span>
                <strong>{[29, 30, 1, 2, 3][i]}</strong>
                <i />
              </button>
            ))}
          </div>
          <div className="schedule-line">
            <span className="schedule-dot" />
            <div>
              <small>OUTBOUND</small>
              <b>{day === 2 ? "09:00" : "07:40"}</b>
              <p>Khalda → University</p>
            </div>
            <span className="tag">Arrive {day === 2 ? "09:45" : "08:00"}</span>
          </div>
          <div className="between-rides">
            <span /> A little time to be a student. <span />
          </div>
          <div className="schedule-line">
            <span className="schedule-dot pink" />
            <div>
              <small>RETURN</small>
              <b>{day === 2 ? "17:00" : "15:00"}</b>
              <p>University → Khalda</p>
            </div>
            <span className="tag">Homeward bound</span>
          </div>
          <div className="week-foot">
            <ShieldCheck size={17} /> Each journey gets its own offer. You're in
            control.
          </div>
        </div>
      </section>
      <section className="section choice-story">
        <div className="section-heading">
          <div>
            <span className="eyebrow">RIDE OPTIONS</span>
            <h2>A seat that suits you.</h2>
          </div>
          <p>
            A quiet moment to yourself.
            <br />
            Or a little company along the way.
          </p>
        </div>
        <div className="ride-panels">
          <Link href="/student/plan" className="ride-panel">
            <div className="ride-panel-top">
              <span className="tag">CAMPUS PRIVATE</span>
              <ArrowUpRight size={24} />
            </div>
            <h3>
              Your space.
              <br />
              Your soundtrack.
            </h3>
            <p>
              One student, a direct route, and a little
              <br />
              breathing room before the day begins.
            </p>
            <CarArt />
            <div className="ride-panel-foot">
              <span>Direct route · 1 passenger</span>
              <b>
                4.50 <small>JOD example</small>
              </b>
            </div>
          </Link>
          <Link href="/student/plan" className="ride-panel shared">
            <div className="ride-panel-top">
              <span className="tag">CAMPUS SHARED · PROPOSED PILOT</span>
              <ArrowUpRight size={24} />
            </div>
            <h3>
              Same direction.
              <br />
              Better together.
            </h3>
            <p>
              Two to four compatible students.
              <br />
              Individual bookings, one shared journey.
            </p>
            <CarArt shared />
            <div className="ride-panel-foot">
              <span>Compatible stops · 2–4 passengers</span>
              <b>
                2.20 <small>coins / seat example</small>
              </b>
            </div>
          </Link>
        </div>
        <div className="fare-explorer">
          <div>
            <span className="eyebrow">A CLEARER PICTURE</span>
            <h3>
              More compatible seats.
              <br />A different fare.
            </h3>
            <p>
              Explore the illustrative price tiers. Your group, timing and route
              still need a feasible match.
            </p>
            <p className="fine">
              Traditional reference 5.00 JOD. Both modes support Standard and
              opt-in Flex.
            </p>
          </div>
          <Seats count={count} onChange={setCount} illustrative />
        </div>
      </section>
      <section className="section balance-story">
        <div>
          <span className="eyebrow">CAMPUS BALANCE</span>
          <h2>
            Less counting.
            <br />
            <em>More going.</em>
          </h2>
          <p>
            Meet Campus Balance. Top up your ride credit, reserve the fare you
            accept, and pay when your trip is complete.
          </p>
          <Link href="/student/balance" className="primary">
            Meet your balance <ArrowUpRight size={18} />
          </Link>
          <div className="balance-story-notes">
            <span>
              <Check size={16} /> Campus coins
            </span>
            <span>
              <Check size={16} /> A clear activity trail
            </span>
          </div>
        </div>
        <div className="balance-story-visual">
          <Illustration kind="balance" />
          <div className="floating-transaction">
            <span className="icon-tile">
              <Check size={20} />
            </span>
            <div>
              <b>Made it to campus.</b>
              <small>Completed Shared seat</small>
            </div>
            <b>
              −2.20 <small>coins</small>
            </b>
          </div>
        </div>
      </section>
      <section className="section confidence-story">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THOUGHT THROUGH, ALL THE WAY</span>
            <h2>A little more peace of mind.</h2>
          </div>
        </div>
        <div className="confidence-grid">
          <div className="confidence-card">
            <span className="icon-tile">
              <Sparkles />
            </span>
            <h3>A thoughtful match.</h3>
            <p>
              Operations reviews compatible routes and arrival times. The
              sandbox demonstrates captain rotation within time and cost limits.
            </p>
            <div className="match-steps">
              <span>YOUR PLAN</span>
              <i />
              <span>YOUR GROUP</span>
              <i />
              <span>YOUR CAPTAIN</span>
            </div>
            <Link href="/operations" className="text-link">
              Explore the matching logic <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="confidence-card protected">
            <span className="icon-tile">
              <ShieldCheck />
            </span>
            <h3>Your fare stays protected.</h3>
            <p>
              A passenger cancels? Your accepted fare stays locked while an
              eligible replacement is considered.
            </p>
            <div className="protection-demo">
              <div>
                <b>2.200 JOD equivalent per student</b>
                <p>
                  {
                    [
                      "3 seats · accepted fare per student",
                      "2 seats · rematch pending",
                      "Replacement found · fare unchanged",
                    ][protection]
                  }
                </p>
              </div>
              <button
                className="secondary"
                onClick={() => setProtection((protection + 1) % 3)}
              >
                {
                  ["Try a cancellation", "Try replacement", "Replay example"][
                    protection
                  ]
                }
              </button>
            </div>
            <small>
              Interactive illustration · actual events are recorded in
              Operations.
            </small>
          </div>
        </div>
      </section>
      <section className="section closing">
        <span className="eyebrow">MAKE YOUR NEXT WEEK A LITTLE LIGHTER</span>
        <h2>
          The campus part?
          <br />
          <em>That's all you.</em>
          <br />
          We'll help with the getting there.
        </h2>
        <Link href="/student/plan" className="primary">
          Let's plan your commute <ArrowUpRight size={19} />
        </Link>
        <div className="closing-links">
          <Link href="/driver">
            Captain workspace <ArrowRight size={15} />
          </Link>
          <Link href="/operations">
            Mobility Intelligence <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </>
  );
}
