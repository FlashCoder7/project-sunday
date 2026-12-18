export const dynamic = 'force-dynamic';

import { getProfileContent, getDirectives, getInterviewState } from "./actions";
import ProfileEditor from "./editor";
import BrainPanel from "./brain";
import InterviewView from "./interview-view";
import "./profile.css";

// Mirrors BRAIN_MAX_DIRECTIVES in apps/worker/config.py — the worker is the
// enforcer; this is display only.
const BRAIN_MAX_DIRECTIVES = 40;

export default async function ProfilePage() {
  const [profile, rules, interview] = await Promise.all([
    getProfileContent(),
    getDirectives(),
    getInterviewState(),
  ]);

  return (
    <div className="page">
      <div className="col profile-body">
        <section>
          <h1 className="page-title profile-title">
            What Sunday knows about me
          </h1>
          <p className="t-sm muted profile-sub">
            Facts, read on every request, so they have a size limit. Edit or
            delete anything here; learned rules are below.
          </p>

          <div className="profile-export-row">
            <a href="/api/export" download className="btn profile-export-btn">
              Export my data
            </a>
            <span className="t-sm muted">
              One JSON file of your messages, tasks, rules and saved data.
            </span>
          </div>

          <div className="interview-section">
            {interview.error ? (
              <p className="error-bar" role="alert">{interview.error}</p>
            ) : (
              <InterviewView state={interview.data} />
            )}
          </div>

          <div id="profile-facts" className="profile-anchor">
            {profile.error ? (
              <p className="error-bar" role="alert">{profile.error}</p>
            ) : (
              <ProfileEditor initialContent={profile.data} />
            )}
          </div>
        </section>

        <section id="learned-rules" className="profile-rules">
          <BrainPanel
            initialDirectives={rules.data}
            readError={rules.error}
            maxDirectives={BRAIN_MAX_DIRECTIVES}
          />
        </section>
      </div>
    </div>
  );
}
