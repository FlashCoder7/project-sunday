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
  const [content, directives, interview] = await Promise.all([
    getProfileContent(),
    getDirectives(),
    getInterviewState(),
  ]);

  return (
    <div className="max-w-[390px] mx-auto p-4 pt-8 flex flex-col gap-10">
      <section>
        <h1 className="text-xl font-semibold mb-2 text-zinc-100">
          What Sunday knows about me
        </h1>
        <p className="text-sm text-zinc-400 mb-6">
          Facts, read on every request, so they have a size limit. Edit or delete anything here; learned rules are below.
        </p>

        <div className="interview-section">
          <InterviewView state={interview} />
        </div>

        <div id="profile-facts" className="scroll-mt-6">
          <ProfileEditor initialContent={content} />
        </div>
      </section>

      <section id="learned-rules" className="scroll-mt-6 border-t border-zinc-800 pt-8">
        <BrainPanel
          initialDirectives={directives}
          maxDirectives={BRAIN_MAX_DIRECTIVES}
        />
      </section>
    </div>
  );
}
