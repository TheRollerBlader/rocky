"use client";

import { useEffect, useRef, useState } from "react";
import { flightTime } from "./scene/timeline";

/** Words on screen for each stretch of scroll: [from, to, heading, line]. */
const CHAPTERS: [number, number, string, string][] = [
  [-1, 0.06, "Rocky 1", "Rock Hill Rocketry’s entry for the 2027 American Rocketry Challenge."],
  [0.075, 0.108, "Components", "Built from scratch: BT-80 payload section over a BT-60 booster."],
  [0.115, 0.155, "Nose cone", "150 mm tangent ogive."],
  [0.16, 0.2, "Altimeter", "Jolly Logic AltimeterTwo in a foam puck, with three vent holes."],
  [0.205, 0.245, "Egg capsule", "Holds two raw eggs in foam."],
  [0.25, 0.29, "Parachute", "18.5 inch ripstop nylon, eight lines."],
  [0.295, 0.335, "Fins", "Three 3/16 inch balsa fins. Static stability 2.01 calibers."],
  [0.34, 0.38, "Motor", "AeroTech F44W-8. 0.82 second burn, 8 second delay."],
  [0.41, 0.46, "Launch pad", "6 foot launch rod."],
  [0.465, 0.535, "Boost", "Reaches about 250 feet per second in the first second."],
  [0.545, 0.615, "Coast", "The motor has burned out."],
  [0.625, 0.675, "Apogee", "About 800 feet, seven seconds after ignition."],
  [0.685, 0.745, "Ejection", "The charge separates the rocket and deploys the parachute."],
  [0.76, 0.9, "Descent", "Simulated with a 10 mph wind."],
  [0.935, 2, "Landing", "Simulated flight time: 38.96 seconds. The target is 37 to 40."],
];

export function Experience() {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLDListElement>(null);
  const [chapter, setChapter] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let dispose = () => {};
    (async () => {
      const { LaunchScene, sample } = await import("./scene/launch-scene");
      if (cancelled || !canvasRef.current) return;
      const scene = new LaunchScene(canvasRef.current, () => setReady(true));
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let p = -1;
      let frame = 0;
      const resize = () => scene.resize();
      resize();
      window.addEventListener("resize", resize);

      const loop = (now: number) => {
        frame = requestAnimationFrame(loop);
        const node = sectionRef.current;
        if (!node) return;
        const rect = node.getBoundingClientRect();
        if (rect.bottom < 0) return; // scrolled past the story
        const target = Math.min(1, Math.max(0, -rect.top / (rect.height - window.innerHeight)));
        p = p < 0 || still || Math.abs(target - p) > 0.2 ? target : p + (target - p) * 0.12;
        scene.render(p, still ? 0 : now);

        setChapter(CHAPTERS.findIndex(([from, to]) => p >= from && p < to));
        const hud = hudRef.current;
        if (hud) {
          const t = flightTime(p);
          const [, alt, speed] = sample(t);
          hud.style.opacity = p > 0.462 ? "1" : "0";
          const values = hud.querySelectorAll("dd");
          values[0].textContent = `${t.toFixed(1)} s`;
          values[1].textContent = `${Math.round(alt)} ft`;
          values[2].textContent = `${Math.round(t >= 38.9 ? 0 : speed)} ft/s`;
        }
      };
      frame = requestAnimationFrame(loop);
      dispose = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("resize", resize);
        scene.dispose();
      };
    })();
    return () => {
      cancelled = true;
      dispose();
    };
  }, []);

  return (
    <section ref={sectionRef} className="story" id="story" aria-label="Rocky, from the launch pad to touchdown">
      <div className="stage">
        <canvas ref={canvasRef} className={ready ? "ready" : ""} aria-hidden="true" />
        {!ready && <p className="loading">Loading…</p>}
        {CHAPTERS.map(([from, , title, line], i) => (
          <div key={title} className={`chapter ${i === chapter ? "on" : ""} ${from < 0 ? "hero" : ""}`}>
            {from < 0 ? <h1>{title}</h1> : <h2>{title}</h2>}
            <p>{line}</p>
          </div>
        ))}
        <dl ref={hudRef} className="hud" aria-label="Simulated flight readout">
          <div><dt>Time</dt><dd>0.0 s</dd></div>
          <div><dt>Altitude</dt><dd>0 ft</dd></div>
          <div><dt>Speed</dt><dd>0 ft/s</dd></div>
        </dl>
      </div>
    </section>
  );
}
