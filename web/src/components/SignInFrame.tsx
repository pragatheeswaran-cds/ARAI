import type { ReactNode } from "react";

/** The drawing beside the sign-in form: a parcel on its way back, the receipt it came with, and accounts linked to one
 *  another. Decoration only, so it is hidden from assistive technology. */
function ReturnsArt() {
  return (
    <svg
      className="signin-art"
      viewBox="0 0 520 380"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <marker
          id="signin-arrow"
          viewBox="0 0 12 12"
          refX="8"
          refY="6"
          markerWidth="9"
          markerHeight="9"
          orient="auto"
        >
          <path
            d="M2 1.5 9 6 2 10.5"
            stroke="#7fd1b0"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* the way back: a dashed loop around the parcel, ending in an arrow */}
      <path
        d="M260 40A150 150 0 1 1 127 120"
        stroke="#7fd1b0"
        strokeWidth="2.5"
        strokeDasharray="2 11"
        markerEnd="url(#signin-arrow)"
      />

      {/* the parcel */}
      <g stroke="#e5e9ef" strokeWidth="2">
        <path
          d="M260 100 350 140 260 180 170 140Z"
          fill="rgba(255,255,255,0.10)"
        />
        <path d="M170 140 260 180V280L170 240Z" fill="rgba(255,255,255,0.05)" />
        <path d="M350 140 260 180V280L350 240Z" fill="rgba(255,255,255,0.02)" />
        <path d="M215 120 305 160V196" stroke="#7fd1b0" />
        <path d="M186 172 234 193V223L186 202Z" />
        <path d="M194 187 226 201M194 198 214 207" strokeWidth="1.5" />
      </g>

      {/* smaller parcels already back */}
      <g stroke="#aeb7c4" strokeWidth="1.7">
        <rect x="38" y="52" width="52" height="38" rx="3" />
        <path d="M64 52V90M38 66H90" />
        <rect x="414" y="40" width="40" height="30" rx="3" />
        <path d="M434 40V70" />
      </g>

      {/* the receipt */}
      <g stroke="#aeb7c4" strokeWidth="1.7">
        <path d="M44 262H104V348L94 340 84 348 74 340 64 348 54 340 44 348Z" />
        <path d="M56 280H92M56 294H92M56 308H80" />
        <path d="M56 324H70" stroke="#7fd1b0" />
      </g>

      {/* accounts that share an address, a phone number or a mailbox */}
      <g stroke="#aeb7c4" strokeWidth="1.7">
        <path d="M428 292 470 262M428 292 482 318M428 292 444 344M470 262 482 318" />
        <circle cx="428" cy="292" r="10" fill="#3d4756" stroke="#7fd1b0" />
        <circle cx="470" cy="262" r="7" fill="#3d4756" />
        <circle cx="482" cy="318" r="7" fill="#3d4756" />
        <circle cx="444" cy="344" r="7" fill="#3d4756" />
      </g>
    </svg>
  );
}

/** The frame of the pages shown before the workspace (sign in, choose your password): the synthetic-data strip, a panel
 *  that says what ARAI is, and the form in a card. */
export function SignInFrame({ children }: { children: ReactNode }) {
  return (
    <div className="signin-screen">
      <div className="strip">
        SYNTHETIC DATA ONLY / Simulated customers and returns / No real person
        or production accuracy claim
      </div>
      <div className="signin-page">
        <section className="signin-hero" aria-label="About ARAI">
          <div>
            <div className="brand">ARAI.</div>
            <p className="signin-name">Adaptive Return Abuse Intelligence</p>
          </div>
          <ReturnsArt />
          <ul className="signin-points">
            <li>Return behaviour ranked into a review queue</li>
            <li>
              Evidence for a human reviewer, never a finding of misconduct
            </li>
            <li>
              Every note and decision recorded under the person who made it
            </li>
          </ul>
        </section>
        <div className="signin-panel">
          <main id="main" className="signin">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
