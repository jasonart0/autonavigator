import patientAppointment from './ehr-patient-appointment.json';

const names = ['date', 'location', 'provider', 'duration'] as const;
type FieldName = typeof names[number];
const selectors = {
  date: 'input[formcontrolname="dpAppDate"]',
  location: 'select[formcontrolname="cmbLocation"]',
  provider: 'select[formcontrolname="cmbProvider"]',
  duration: 'select[formcontrolname="cmbDuration"]',
};
const visible = (element: HTMLElement) => element.getClientRects().length > 0 &&
  !element.closest('[hidden], [inert], [aria-hidden="true"]');
const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export function appointmentDraftTopic(request: string): string | undefined {
  const separator = /\bwith\s+(?=(?:date|location|provider|duration)\s*[:=])/i.exec(request);
  return separator ? request.slice(0, separator.index).trim() : undefined;
}

function requestedFields(request: string): Map<FieldName, string> {
  const topic = appointmentDraftTopic(request);
  const values = new Map<FieldName, string>();
  if (!topic) return values;
  const suffix = request.slice(topic.length).replace(/^\s*with\s+/i, '');
  for (const part of suffix.split(/[,;]/)) {
    const field = /^\s*(date|location|provider|duration)\s*[:=]\s*([^\r\n]{1,100})$/i.exec(part);
    if (!field) continue;
    const key = field[1].toLowerCase() as FieldName;
    if (values.has(key)) throw new Error('Each draft field must be provided once.');
    values.set(key, field[2].trim());
  }
  return values;
}

function dateValue(value: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return;
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return;
  return `${match[2]}/${match[3]}/${match[1]}`;
}

function availableOption(field: HTMLSelectElement, name: FieldName, value: string) {
  const options = [...field.options].filter((option) =>
    !!option.value && !option.disabled && !option.closest('optgroup[disabled]') &&
    normalize(option.text) === normalize(value));
  if (options.length === 1) return options[0].value;
  if (name === 'duration' && /^\d{1,3}$/.test(value)) {
    const captions = new Set([`${value} min`, `${value} minutes`]);
    const durations = [...field.options].filter((option) => !!option.value && !option.disabled &&
      !option.closest('optgroup[disabled]') && captions.has(normalize(option.text)));
    if (durations.length === 1) return durations[0].value;
  }
  return undefined;
}

/** Fill only explicitly requested controls in the already opened live appointment draft. */
export async function fillEhrAppointmentDraft(
  document: Document, request: string, signal: AbortSignal, authorized: () => boolean,
): Promise<string> {
  const fields = requestedFields(request);
  if (!fields.size) return 'New Appointment is open. Say which date, location, provider or duration to fill.';
  const unique = (selector: string) => {
    const matches = [...document.querySelectorAll<HTMLElement>(selector)].filter(visible);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const chart = unique(patientAppointment.availableWhen.selector);
  const modal = unique('ngb-modal-window');
  const popup = modal?.querySelector<HTMLElement>('appointment-popup');
  const check = () => {
    signal.throwIfAborted();
    if (!authorized() || !chart || chart !== unique(patientAppointment.availableWhen.selector) ||
        !modal || modal !== unique('ngb-modal-window') || !popup?.isConnected || !visible(popup) ||
        popup.querySelector('.mx-modal-title')?.textContent?.trim() !== 'New Appointment')
      throw new Error('The authorized appointment form is unavailable.');
    return popup;
  };
  const applied: FieldName[] = [];
  const pending: FieldName[] = [];
  const refresh = new Map<FieldName, readonly HTMLOptionElement[]>();
  const dependsOn: Record<FieldName, readonly FieldName[]> = {
    date: [], location: [], provider: ['location'], duration: ['date', 'location', 'provider'],
  };
  for (const name of names) {
    const requested = fields.get(name);
    if (!requested) continue;
    if (dependsOn[name].some((dependency) => pending.includes(dependency))) {
      pending.push(name);
      continue;
    }
    const previous = refresh.get(name);
    const deadline = Date.now() + (previous ? 3000 : 0);
    for (;;) {
      const matches = [...check().querySelectorAll<HTMLInputElement | HTMLSelectElement>(selectors[name])]
        .filter((field) => visible(field) && !field.matches(':disabled, [aria-disabled="true"], [readonly]'));
      const field = matches.length === 1 ? matches[0] : undefined;
      const value = field instanceof HTMLInputElement && name === 'date' ? dateValue(requested)
        : field instanceof HTMLSelectElement && (!previous || field.options.length !== previous.length ||
          [...field.options].some((option, index) => option !== previous[index]))
          ? availableOption(field, name, requested) : undefined;
      if (field && value !== undefined) {
        const current = check();
        if (field.value !== value) {
          for (const next of names) if (fields.has(next) && dependsOn[next].includes(name)) {
            const select = current.querySelector<HTMLSelectElement>(selectors[next]);
            refresh.set(next, select ? [...select.options] : []);
          }
          field.value = value;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
          if (name === 'date') field.dispatchEvent(new Event('blur'));
        }
        (field.value === value ? applied : pending).push(name);
        break;
      }
      if (Date.now() >= deadline) {
        pending.push(name);
        break;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    }
  }
  return [
    applied.length ? `Filled ${applied.join(', ')}.` : '',
    pending.length ? `Could not verify ${pending.join(', ')}.` : '',
    'Appointment has not been submitted.',
  ].filter(Boolean).join(' ');
}
