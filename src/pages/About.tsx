import { TEAM } from "../data/pages";
import { PageHeader } from "./PageHeader";

// The about page: just the team for now, three to a row, each photo on a
// polaroid card like the landing page's (.media-frame-polaroid), with the
// person's name in a pill on its chin and their role printed beside it, as a
// card label's company and year are.
export function AboutPage() {
  return (
    <>
      <PageHeader />

      <section className="page-body about">
        <ul className="team">
          {TEAM.map((member, i) => (
            <li key={i} className="team-card">
              <div className="media-frame media-frame-polaroid">
                <div className="media-screen team-photo">
                  <img src={member.photo} alt={member.name} draggable={false} />
                </div>
                <div className="media-tags">
                  <div className="media-label">
                    <span className="tag team-name">{member.name}</span>
                    <span className="media-year team-role">{member.role}</span>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
