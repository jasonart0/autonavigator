/** The EHR catalogue's practice workflow uses this isolated, fictional workspace. */
export function createEhrScribePreview(document: Document) {
  let panel: HTMLElement | undefined;
  return (id: string | null) => {
    panel?.remove();
    panel = undefined;
    if (id !== 'ai-scribe-demo') return;

    const preview = document.createElement('section');
    preview.setAttribute('data-ehr-scribe-preview', '');
    preview.setAttribute('aria-label', 'AI Scribe practice preview');
    Object.assign(preview.style, {
      position: 'fixed', inset: '12vh auto auto 50%', transform: 'translateX(-50%)',
      zIndex: '11999', width: 'min(38rem, calc(100vw - 2rem))', boxSizing: 'border-box',
      maxHeight: '75vh', overflow: 'auto', padding: '1.25rem', borderRadius: '0.75rem',
      border: '1px solid #94a3b8', background: '#fff', color: '#0f172a',
      boxShadow: '0 12px 36px #0f172a33', font: '1rem/1.5 system-ui, sans-serif',
    });
    preview.innerHTML = `
      <header>
        <button type="button" data-close-preview style="float: right">Close preview</button>
        <h2>AI Scribe practice preview</h2>
      </header>
      <article data-ehr-scribe-input>
        <h3>Visit input</h3>
        <p>Practice reviewing a fictional visit using a prepared transcript.</p>
      </article>
      <article data-ehr-scribe-transcript>
        <h3>Sample transcript</h3>
        <p><strong>Staff:</strong> What would you like us to note today?</p>
        <p><strong>Sample patient:</strong> Please confirm my follow-up appointment.</p>
      </article>
      <button type="button" data-ehr-scribe-show-draft aria-expanded="false">Show sample draft</button>
      <article data-ehr-scribe-draft hidden>
        <h3>Draft review</h3>
        <p><strong>Visit summary:</strong> The sample patient asked to confirm the follow-up appointment.</p>
        <p>Compare the draft with the transcript and correct any omissions before charting.</p>
      </article>`;
    const showDraft = preview.querySelector<HTMLButtonElement>('[data-ehr-scribe-show-draft]')!;
    const draft = preview.querySelector<HTMLElement>('[data-ehr-scribe-draft]')!;
    showDraft.addEventListener('click', () => {
      draft.hidden = false;
      showDraft.setAttribute('aria-expanded', 'true');
    });
    preview.querySelector<HTMLButtonElement>('[data-close-preview]')!.addEventListener('click', () => {
      preview.remove();
      panel = undefined;
    });
    document.body.append(preview);
    panel = preview;
  };
}
