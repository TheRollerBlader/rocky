import { BuildLog } from "@/components/build-log";
import { Experience } from "@/components/experience";
import { Gallery } from "@/components/gallery";
import { Stats } from "@/components/stats";
import { Support } from "@/components/support";
import { Team } from "@/components/team";

export default function Home() {
  return (
    <>
      <a className="skip" href="#stats">
        Skip to the results
      </a>
      <header className="site-head">
        <a href="#story">Rocky</a>
        <nav aria-label="Main">
          <a href="#story">Flight</a>
          <a href="#stats">Results</a>
          <a href="#support">Support</a>
        </nav>
      </header>
      <main>
        <Experience />
        <div className="record">
          <Stats />
          <Gallery />
          <BuildLog />
          <Team />
          <Support />
          <footer className="band">
            <p>Rock Hill High School, Prosper, Texas · American Rocketry Challenge 2027 · Designed by <a href="https://krishbharadiya.site">Krish Bharadiya</a></p>
          </footer>
        </div>
      </main>
    </>
  );
}
