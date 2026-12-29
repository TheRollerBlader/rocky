const TEAM = ["Krish Bharadiya", "Ammar Shaikh", "Pranav Bhat", "Abhinav Chintala", "Arham Ahsan"];

export function Team() {
  return (
    <section className="band" id="team" aria-labelledby="team-title">
      <h2 id="team-title">Team</h2>
      <ul className="rows">
        {TEAM.map((name, i) => (
          <li key={name}>
            <b>{name}</b>
            <span>{i === 0 ? "Founder and designer" : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
