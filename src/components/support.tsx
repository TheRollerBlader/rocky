"use client";

import { useState } from "react";

const TIERS = [
  ["Lead sponsor", "$1,000+", "Primary airframe logo on Rocky 1"],
  ["Fin sponsor", "$500", "Fin decal branding"],
  ["Motor sponsor", "$250", "Motor reloads for test flights"],
  ["Supporter", "$100", "Eggs and parachutes"],
];

export function Support() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(tier: string, amount: string) {
    try {
      await navigator.clipboard.writeText(
        `Rocky 1, Rock Hill High School Rocketry (ARC 2027)\nI would like to support the team as a ${tier} (${amount}).\nPlease send the booster club donation details.`,
      );
      setCopied(tier);
    } catch {
      setCopied(null);
    }
  }

  return (
    <section className="band" id="support" aria-labelledby="support-title">
      <h2 id="support-title">Sponsorship</h2>
      <p className="lead">Copy a note and send it to our booster club coordinator.</p>
      <ul className="rows">
        {TIERS.map(([tier, amount, perk]) => (
          <li key={tier}>
            <b>{tier} · {amount}</b>
            <span>{perk}</span>
            <span>
              <button type="button" onClick={() => void copy(tier, amount)}>
                {copied === tier ? "Copied" : "Copy note"}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
