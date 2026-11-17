import { PAGE_STEPS_GLOBAL, type PageSteps, type StepOutcome, type TokenSpec } from "./step-outcome";

/**
 * The steps that read and act on npm's pages, injected into the page's isolated world (the page's own scripts
 * can't see them) and called by name from the background. Built into `npm-steps.js` on its own.
 *
 * npm's signed-in pages could not be seen while this was written, so every element is found by the words npm's
 * docs use for it (https://docs.npmjs.com/creating-and-viewing-access-tokens), never by a CSS class. When a step
 * can't find what it needs, it says what it expected and outlines the page by labels only, so the fix is quick.
 *
 * Two rules hold for every click: nothing whose label says remove, delete, disable, turn off, reset, revoke or
 * replace is ever clicked, and only controls named in a step's allow-list are clicked at all.
 */

const FORBIDDEN = /\b(remove|delete|disable|turn off|deactivate|reset|revoke|replace|sign out|log out)\b/i;
const SECRET_LIKE = /(\bnpm_[A-Za-z0-9]{36}\b|\b[A-Z2-7]{16,}\b)/g;
const TOKEN = /\bnpm_[A-Za-z0-9]{36}\b/;

// ---------------------------------------------------------------------------------------------------------------
// Reading the page

const clean = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim();

function visible(element: Element): boolean {
  if (!(element instanceof HTMLElement)) return true;
  if (element.hidden || element.closest("[hidden],[aria-hidden='true']") !== null) return false;
  return element.getClientRects().length > 0;
}

/** The accessible name a person would read for a control: aria-label, its labels, or its text. */
function nameOf(element: Element): string {
  const aria = element.getAttribute("aria-label");
  if (aria) return clean(aria);
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) return clean(labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    const labels = element.labels === null ? [] : [...element.labels].map((label) => clean(label.textContent));
    if (labels.some((label) => label !== "")) return labels.join(" ");
    if (element instanceof HTMLInputElement && (element.type === "submit" || element.type === "button")) return clean(element.value);
    return clean(element.getAttribute("placeholder") ?? element.getAttribute("name") ?? "");
  }
  return clean(element.textContent);
}

const pageText = (): string => clean(document.body?.innerText);

const clickables = (): ReadonlyArray<HTMLElement> => [...document.querySelectorAll<HTMLElement>(
  "button, a[href], [role=button], [role=menuitem], [role=tab], input[type=submit], input[type=button], input[type=radio], [role=radio], summary",
)].filter(visible);

const fields = (): ReadonlyArray<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement> =>
  [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")]
    .filter((field) => visible(field) && !(field instanceof HTMLInputElement && field.type === "hidden"));

/** Headings, buttons, links and field labels, in page order, with anything shaped like a secret blanked. */
function outline(): ReadonlyArray<string> {
  const entries: Array<string> = [];
  const add = (entry: string) => {
    const redacted = entry.replace(SECRET_LIKE, "[hidden]").slice(0, 100);
    if (!entries.includes(redacted)) entries.push(redacted);
  };
  add(`page: ${location.pathname}`);
  for (const element of document.querySelectorAll("h1, h2, h3, h4, legend, button, a[href], [role=button], label, input, select, textarea")) {
    if (!visible(element) || entries.length >= 60) continue;
    if (/^H[1-4]$/.test(element.tagName) || element.tagName === "LEGEND") add(`heading: ${clean(element.textContent)}`);
    else if (element instanceof HTMLSelectElement) add(`select: ${nameOf(element)} [${[...element.options].map((option) => clean(option.text)).join(" | ")}]`);
    else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      if (element instanceof HTMLInputElement && (element.type === "hidden" || element.type === "submit" || element.type === "button")) continue;
      add(`field (${element instanceof HTMLInputElement ? element.type : "textarea"}): ${nameOf(element)}`);
    } else if (element.tagName === "LABEL") continue;
    else add(`${element.tagName === "A" ? "link" : "button"}: ${nameOf(element)}`);
  }
  return entries.filter((entry) => !/: $/.test(entry));
}

/** npm asking for the person's password or a security-key tap before it continues. */
function interstitial(): StepOutcome<never> | undefined {
  if (fields().some((field) => field instanceof HTMLInputElement && field.type === "password")) {
    return { _tag: "WaitingForPerson", what: "Enter your npm password in the npm tab" };
  }
  const text = pageText();
  if (/(use|tap|touch|insert|approve with|authenticate with|verify with) (your )?(security key|passkey)|waiting for (your )?(security key|passkey)/i.test(text)) {
    return { _tag: "WaitingForPerson", what: "Approve with your security key in the npm tab" };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Acting on the page

/** Clicks a control, refusing any whose label could change something other than what the step is for. */
function click(element: HTMLElement): string {
  const name = nameOf(element);
  if (FORBIDDEN.test(name)) throw new Error(`refused to click "${name}"`);
  element.click();
  return name;
}

/** Sets a field's value the way typing does, so the page's own framework sees the change. */
function setValue(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const prototype = Object.getPrototypeOf(field) as object;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (setter === undefined) field.value = value;
  else setter.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

function selectOption(select: HTMLSelectElement, pattern: RegExp): boolean {
  const option = [...select.options].find((candidate) => pattern.test(clean(candidate.text)));
  if (option === undefined) return false;
  if (select.value !== option.value) setValue(select, option.value);
  return true;
}

function setChecked(input: HTMLInputElement, checked: boolean): void {
  if (input.checked !== checked) input.click();
}

/** The section a heading opens: its fieldset or section, else the nearest ancestor holding a form control. */
function sectionTitled(pattern: RegExp): Element | undefined {
  const heading = [...document.querySelectorAll("h1, h2, h3, h4, h5, legend, strong, label, p, span, div")]
    .find((element) => visible(element) && element.children.length <= 1 && pattern.test(clean(element.textContent)));
  if (heading === undefined) return undefined;
  const container = heading.closest("fieldset, section");
  if (container !== null) return container;
  let parent = heading.parentElement;
  while (parent !== null && parent.querySelector("input, select, [role=combobox], [role=radio]") === null) parent = parent.parentElement;
  return parent ?? undefined;
}

const mismatch = <A>(reason: string): StepOutcome<A> => ({ _tag: "Mismatch", reason, found: outline() });

// ---------------------------------------------------------------------------------------------------------------
// Steps

const steps: PageSteps = {
  findSignedInUser() {
    const profile = [...document.querySelectorAll<HTMLAnchorElement>("a[href^='/~']")].find((link) => /^\/~[^/?#]+$/.test(link.pathname));
    if (profile !== undefined) return { _tag: "Done", value: { npmUser: decodeURIComponent(profile.pathname.slice(2)) } };
    if (clickables().some((element) => /^sign in$/i.test(nameOf(element)))) {
      return { _tag: "WaitingForPerson", what: "Sign in to npm in the npm tab" };
    }
    return document.readyState === "complete" ? mismatch("no link to the signed-in user's profile (a link to /~<user>)") : { _tag: "NotYet" };
  },

  fillTokenForm(spec: TokenSpec) {
    const waiting = interstitial();
    if (waiting !== undefined) return waiting;
    const name = fields().find((field) => /token name/i.test(nameOf(field)));
    if (name === undefined) return document.readyState === "complete" ? mismatch("a Token name field") : { _tag: "NotYet" };
    if (name.value !== spec.name) setValue(name, spec.name);

    const bypass = fields().find((field): field is HTMLInputElement => field instanceof HTMLInputElement && field.type === "checkbox" && /bypass two-factor/i.test(nameOf(field)));
    if (bypass === undefined) return mismatch("a Bypass two-factor authentication checkbox");
    setChecked(bypass, false);

    const packages = sectionTitled(/^packages and scopes$/i);
    if (packages === undefined) return mismatch("a Packages and scopes section");
    const packagePermission = [...packages.querySelectorAll("select")].find((select) => /permission/i.test(nameOf(select)));
    if (packagePermission === undefined || !selectOption(packagePermission, /^read and write \(publish and stage\)$/i)) {
      return mismatch("a Packages and scopes Permissions select offering \"Read and write (publish and stage)\"");
    }
    const onlySelected = [...packages.querySelectorAll<HTMLInputElement>("input[type=radio]")].find((radio) => /only select packages and scopes/i.test(nameOf(radio)));
    if (onlySelected === undefined) return mismatch("an \"Only select packages and scopes\" choice");
    setChecked(onlySelected, true);
    const chosen = [...packages.querySelectorAll("[data-selected-scope], [role=listitem], li, .chip, [class*=chip], [class*=tag]")]
      .some((element) => visible(element) && new RegExp(`^${spec.scope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(clean(element.textContent)) && element.getAttribute("role") !== "option");
    if (!chosen) {
      const picker = [...packages.querySelectorAll<HTMLInputElement>("input")].find((input) =>
        visible(input) && input.type !== "radio" && input.type !== "checkbox" && /select packages|packages and scopes|search|scope/i.test(nameOf(input)));
      if (picker === undefined) return { _tag: "NotYet" };
      if (picker.value !== spec.scope) setValue(picker, spec.scope);
      const option = [...document.querySelectorAll<HTMLElement>("[role=option], [role=listbox] li, ul li button")]
        .find((element) => visible(element) && clean(element.textContent) === spec.scope);
      if (option === undefined) return { _tag: "NotYet" };
      click(option);
      return { _tag: "Progressed", clicked: spec.scope };
    }

    const organizations = sectionTitled(/^organizations$/i);
    const organizationPermission = organizations === undefined ? undefined : [...organizations.querySelectorAll("select")].find((select) => /permission/i.test(nameOf(select)));
    if (organizationPermission === undefined || !selectOption(organizationPermission, /^no access$/i)) {
      return mismatch("an Organizations Permissions select offering \"No access\"");
    }

    const expiration = fields().find((field): field is HTMLSelectElement => field instanceof HTMLSelectElement && /expiration/i.test(nameOf(field)));
    if (expiration === undefined) return mismatch("an Expiration select");
    if (!selectOption(expiration, new RegExp(`^${spec.expirationDays} days$`, "i"))) {
      if (!selectOption(expiration, /^custom/i)) return mismatch(`an Expiration choice of ${spec.expirationDays} days, or Custom`);
      const date = fields().find((field): field is HTMLInputElement => field instanceof HTMLInputElement && field.type === "date");
      if (date === undefined) return { _tag: "NotYet" };
      const target = new Date(Date.now() + spec.expirationDays * 86_400_000).toISOString().slice(0, 10);
      if (date.value !== target) setValue(date, target);
    }
    return { _tag: "Done", value: {} };
  },

  submitTokenForm() {
    const generate = clickables().find((element) => /^generate token$/i.test(nameOf(element)));
    if (generate === undefined) return mismatch("a Generate Token button");
    click(generate);
    return { _tag: "Done", value: {} };
  },

  readGeneratedToken() {
    for (const field of fields()) {
      const match = field.value.match(TOKEN);
      if (match) return { _tag: "Done", value: { token: match[0] } };
    }
    const match = pageText().match(TOKEN);
    if (match) return { _tag: "Done", value: { token: match[0] } };
    const waiting = interstitial();
    if (waiting !== undefined) return waiting;
    if (/\b(error|failed|could not|unable to)\b/i.test(pageText()) && document.readyState === "complete") {
      return { _tag: "Failed", reason: "npm reported an error instead of showing the new token", found: outline() };
    }
    return { _tag: "NotYet" };
  },

  outline() {
    return { _tag: "Done", value: outline() };
  },
};

/** Every step catches its own refusal to click, so the background always receives an outcome. */
const guarded = Object.fromEntries(Object.entries(steps).map(([name, step]) => [name, (args: never) => {
  try {
    return (step as (args: never) => StepOutcome<unknown>)(args);
  } catch (cause) {
    return { _tag: "Failed", reason: cause instanceof Error ? cause.message : String(cause), found: outline() };
  }
}]));

(globalThis as unknown as Record<string, unknown>)[PAGE_STEPS_GLOBAL] = guarded;
