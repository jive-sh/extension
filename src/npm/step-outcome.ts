/**
 * What one look at an npm page found. The background runs a step (`page-steps.ts`) in the page about once a
 * second until it is `Done` or stops; every other outcome says why it is not done yet. `found` is an outline of
 * the page's labels (headings, buttons, links, field labels), never a value typed or shown in it.
 */
export type StepOutcome<A> =
  | { readonly _tag: "Done"; readonly value: A }
  /** It clicked something on the way (a menu, a method, Continue); the next look sees where that led. */
  | { readonly _tag: "Progressed"; readonly clicked: string }
  /** npm is asking the person for something only they can give: their password, or a security-key tap. */
  | { readonly _tag: "WaitingForPerson"; readonly what: string }
  /** The page is still loading or rendering what the step looks for. */
  | { readonly _tag: "NotYet" }
  /** npm answered, and the answer is a refusal. */
  | { readonly _tag: "Failed"; readonly reason: string; readonly found: ReadonlyArray<string> }
  /** The page is not shaped the way this step expects. */
  | { readonly _tag: "Mismatch"; readonly reason: string; readonly found: ReadonlyArray<string> };

/** The token form's settings, which the brief fixes. */
export interface TokenSpec {
  readonly name: string;
  readonly scope: string;
  readonly expirationDays: number;
}

/** The steps the page script offers, each with its argument and the value it is done with. */
export interface PageSteps {
  /** On npm's home page: the signed-in user, from the link to their profile. */
  findSignedInUser(args: {}): StepOutcome<{ readonly npmUser: string }>;
  fillTokenForm(args: TokenSpec): StepOutcome<{}>;
  submitTokenForm(args: {}): StepOutcome<{}>;
  readGeneratedToken(args: {}): StepOutcome<{ readonly token: string }>;
  /** The page's outline, for a stop the background decides on (a step that stayed `NotYet` too long). */
  outline(args: {}): StepOutcome<ReadonlyArray<string>>;
}

export type StepName = keyof PageSteps;
export type StepArgs<S extends StepName> = Parameters<PageSteps[S]>[0];
export type StepValue<S extends StepName> = ReturnType<PageSteps[S]> extends StepOutcome<infer A> ? A : never;

/** The global the page script defines in the extension's isolated world. */
export const PAGE_STEPS_GLOBAL = "__jiveNpmSteps";
