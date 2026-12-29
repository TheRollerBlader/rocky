const LOG = [
  { date: "October 2026", title: "Design finalized", detail: "24,970 simulated flights. Stability 2.01 cal." },
  { date: "November 2026", title: "Airframe build", detail: "BT-80 and BT-60 tubes, egg capsule, balsa fins." },
  { date: "December 2026", title: "Ground ejection test", detail: "Parachute, wadding and altimeter." },
  { date: "Spring 2027", title: "Flight testing", detail: "Two eggs, 800 foot target." },
];

export function BuildLog() {
  return (
    <section className="band" id="log" aria-labelledby="log-title">
      <h2 id="log-title">Timeline</h2>
      <ol className="rows">
        {LOG.map((entry) => (
          <li key={entry.title}>
            <b>{entry.title}</b>
            <span>{entry.detail}</span>
            <span>{entry.date}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
