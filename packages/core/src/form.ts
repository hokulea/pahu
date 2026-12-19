import { getProperty, setProperty } from 'dot-prop';

import { isFormFieldElement, makeSignal } from './-utils';
import { VALIDATION_EVENTS } from './definitions';
import { createField } from './field';
import {
  isValidationSchema,
  normalizePathSegment,
  transformSchemaPath,
  transformValidationResponse,
  validateNativeField,
  validateSchema
} from './validation';

import type { Signal, SignalFactory } from './-utils';
import type {
  FieldNames,
  Issue,
  UserData,
  UserValue,
  ValidatedHandler,
  ValidationMode,
  ValidationResponse,
  ValidationResult
} from './definitions';
import type { Field, FieldAPI, FieldConfig } from './field';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Except, OptionalKeysOf } from 'type-fest';

// #region Config & Types

export type FormOutput<DATA extends UserData> = Record<string, FormDataEntryValue> & DATA;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SubmitHandler<DATA extends Record<string, any> = any> = (
  data: DATA
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
) => void | ValidationResult<DATA> | Promise<ValidationResult<DATA> | void>;

/**
 * Callback used for field level validation
 */
export type FormValidationHandler<DATA extends UserData = UserData> = (data: {
  data: FormOutput<DATA>;
}) => ValidationResponse | Promise<ValidationResponse>;

/** Validator for a Form. Either a callback function or pass a schema */
type FormValidator<DATA extends UserData> = FormValidationHandler<DATA> | StandardSchemaV1;

/**
 * Configuration for a Form
 */
export interface FormConfig<DATA extends UserData> {
  /**
   * Register the `<form>` element
   */
  element?: HTMLFormElement;

  /**
   * The data for the form
   */
  data?: DATA | undefined;

  /**
   * Validation happens when this event is triggered
   */
  validateOn?: ValidationMode | undefined;

  /**
   * Revalidation happens when this event is triggered
   */
  revalidateOn?: ValidationMode | undefined;

  /**
   * Whether native validation is ignored
   */
  ignoreNativeValidation?: boolean;

  /**
   * Validation for the form
   */
  validate?: FormValidator<DATA>;

  /**
   * Called when the user has submitted the form and no validation errors have been determined.
   */
  submit?: SubmitHandler;

  /**
   * Called when the form is validated.
   *
   * Happens when:
   *
   * - form is submitted, but invalid
   * - a validation event is triggered
   */
  validated?: ValidatedHandler;

  /** For advanced usage, mostly for framework integration */
  subtle?: {
    makeSignal?: SignalFactory;
  };
}

type FormConfigDefaults<DATA extends UserData> = Except<
  Required<Pick<FormConfig<DATA>, OptionalKeysOf<FormConfig<DATA>>>>,
  'submit' | 'element' | 'data' | 'validate' | 'validated'
> & {
  subtle: Required<FormConfig<DATA>['subtle']>;
};

const DEFAULT_CONFIG: FormConfigDefaults<UserData> = {
  validateOn: 'submit',
  revalidateOn: 'change',
  ignoreNativeValidation: false,
  subtle: {
    makeSignal: makeSignal
  }
};

type InternalFormConfig<DATA extends UserData> = FormConfig<DATA> & FormConfigDefaults<DATA>;

// #region API

/**
 * Form
 */
export interface FormAPI<DATA extends UserData> {
  /** Whether the form is currently invalid (due to failing validations) */
  readonly invalid: boolean;

  /** Issues with this form */
  readonly issues: Issue[];

  /** The event at which fields will be validated (can be overridden at field level) */
  readonly fieldValidationEvent: ValidationMode | undefined;

  /** The event at which fields will be revalidated (can be overridden at field level) */
  readonly fieldRevalidationEvent: ValidationMode | undefined;

  /** Whether native validation will ignoret (can be overridden at field level) */
  readonly ignoreNativeValidation: boolean;

  /**
   * Update the config
   *
   * @param config the new config
   */
  updateConfig(config: FormConfig<DATA>): void;

  /**
   * Create a new field in the form
   *
   * @param config The config for the field
   */
  createField<NAME extends string, VALUE = NAME extends keyof DATA ? DATA[NAME] : UserValue>(
    config: FieldConfig<DATA, NAME, VALUE>
  ): FieldAPI<DATA, NAME, VALUE>;

  /**
   * Remove a field from the form
   *
   * @param field the field to remove
   */
  removeField<NAME extends string, VALUE = NAME extends keyof DATA ? DATA[NAME] : UserValue>(
    field: FieldAPI<DATA, NAME, VALUE>
  ): void;

  /**
   * Get's the value from a field
   *
   * @param name the field's name
   */
  getFieldValue(name: FieldNames<DATA> | (string & {})): unknown;

  /**
   * Validate the form
   */
  validate(): Promise<ValidationResult>;

  /**
   * Submit the form, will run validation
   *
   * Use `submit` and `invalidated` handlers
   */
  submit(): Promise<ValidationResult>;

  /**
   * Reset the form
   */
  reset(): void;

  /** For advanced usage, mostly for framework integration */
  subtle: {
    registerElement(element: HTMLFormElement): void;
  };
}

// #region Form

/** Form implementation */
export class Form<DATA extends UserData> implements FormAPI<DATA> {
  #config!: Omit<InternalFormConfig<DATA>, 'element'>;
  #fields = new Map<string, Field<DATA>>();
  #element?: HTMLFormElement;
  #data: DATA = {} as DATA;

  #issues: Signal<Issue[]>;
  #invalid: Signal<boolean>;

  constructor(config: FormConfig<DATA> = {}) {
    this.updateConfig(config);

    this.#issues = this.#config.subtle.makeSignal<Issue[]>([]);
    this.#invalid = this.#config.subtle.makeSignal(false);
  }

  subtle = {
    registerElement: (element: HTMLFormElement): void => {
      this.#registerElement(element);
    }
  };

  makeSignal<T>(t?: T): Signal<T> {
    return this.#config.subtle.makeSignal(t);
  }

  updateConfig(config: FormConfig<DATA>): void {
    const element = config.element;
    const conf = { ...config };

    delete conf.element;

    this.#config = {
      // eslint-disable-next-line unicorn/no-useless-fallback-in-spread, @typescript-eslint/no-unnecessary-condition
      ...(this.#config ?? {}),
      ...DEFAULT_CONFIG,
      ...conf
    } as InternalFormConfig<DATA>;

    if (config.data) {
      this.#data = config.data;

      for (const field of this.#fields.values()) {
        field.updateConfig();
      }
    }

    if (element) {
      this.#registerElement(element);
    }
  }

  get invalid(): boolean {
    return this.#invalid.get();
  }

  getInitialFieldData<NAME extends string = FieldNames<DATA> | (string & {})>(
    name: NAME
  ): (NAME extends keyof DATA ? DATA[NAME] : UserValue) | undefined {
    return getProperty(this.#data, name as string);
  }

  #getFormData = (): Record<string, FormDataEntryValue> => {
    const data = new FormData(this.#element);

    return Object.fromEntries(data.entries()) as Record<string, FormDataEntryValue>;
  };

  #getFieldData = () => {
    return Object.fromEntries(this.#fields.values().map((f) => [f.name, f.value]));
  };

  // #region Elements

  #registerElement(element: HTMLFormElement): void {
    if (this.#element) {
      this.#unregisterEventListeners(this.#element);
    }

    this.#element = element;

    this.#registerEventListeners(this.#element);
  }

  #registerEventListeners(element: HTMLFormElement) {
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    element.addEventListener('submit', this.handleSubmit, false);

    for (const event of VALIDATION_EVENTS.filter((e) => e !== 'submit')) {
      // eslint-disable-next-line @typescript-eslint/no-misused-promises
      element.addEventListener(event, this.handleValidation, false);
    }
  }

  #unregisterEventListeners(element: HTMLFormElement) {
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    element.removeEventListener('submit', this.handleSubmit, false);

    for (const event of VALIDATION_EVENTS.filter((e) => e !== 'submit')) {
      // eslint-disable-next-line @typescript-eslint/no-misused-promises
      element.removeEventListener(event, this.handleValidation, false);
    }
  }

  // #region Submission

  submit = async (): Promise<ValidationResult<Record<string, unknown>>> => {
    return await this.handleSubmit();
  };

  handleSubmit = async (
    event?: SubmitEvent
  ): Promise<ValidationResult<Record<string, unknown>>> => {
    event?.preventDefault();

    const validationResult = await this.validate();

    if (!validationResult.success) {
      this.#invalid.set(true);
      this.#config.validated?.('submit', validationResult);

      return validationResult;
    }

    const data = {};

    for (const [key, value] of Object.entries(validationResult.value)) {
      setProperty(data, key, value);
    }

    const submitResult = await this.#config.submit?.(data);
    const valid = !submitResult || submitResult.success;

    if (!valid) {
      const normalizedIssues = this.#normalizeIssues(submitResult.issues);

      this.#attachIssues(normalizedIssues);
      this.#invalid.set(false);

      return {
        success: false,
        value: data,
        issues: normalizedIssues
      };
    }

    return {
      success: true,
      value: data
    };
  };

  reset = (): void => {
    this.#element?.reset();
  };

  // #region Fields

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createField = (config: any): FieldAPI<DATA, any, any> => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    const field = createField<DATA, typeof config.name, typeof config.value>({
      ...config,
      form: this
    });

    // @ts-expect-error yeah, obviously sth is weird about typescript
    this.#registerField(field);

    return field;
  };

  removeField<NAME extends string, VALUE = NAME extends keyof DATA ? DATA[NAME] : UserValue>(
    field: FieldAPI<DATA, NAME, VALUE>
  ): void {
    field.dispose();
    this.#unregisterField(field);
  }

  #registerField<NAME extends string, VALUE = NAME extends keyof DATA ? DATA[NAME] : UserValue>(
    field: Field<DATA, NAME, VALUE>
  ): void {
    if (this.#fields.has(field.name)) {
      throw new Error(`Cannot register Field. Field with name '${field.name}' already exists`);
    }

    // @ts-expect-error yeah, we cannot know the key in the constructor of the
    // class
    this.#fields.set(field.name, field);
  }

  #unregisterField<NAME extends string, VALUE = NAME extends keyof DATA ? DATA[NAME] : UserValue>(
    field: FieldAPI<DATA, NAME, VALUE>
  ): void {
    if (this.#fields.has(field.name)) {
      this.#fields.delete(field.name);
    }
  }

  getField = (
    name: FieldNames<DATA> | (string & {})
  ):
    | Field<
        DATA,
        FieldNames<DATA> | (string & {}),
        keyof DATA & string extends keyof DATA ? DATA[keyof DATA & string] : unknown
      >
    | undefined => {
    if (this.#fields.has(name)) {
      return this.#fields.get(name) as Field<
        DATA,
        FieldNames<DATA> | (string & {}),
        keyof DATA & string extends keyof DATA ? DATA[keyof DATA & string] : unknown
      >;
    }

    return;
  };

  getFieldValue = (name: FieldNames<DATA> | (string & {})): unknown => {
    const field = this.getField(name);

    if (field) {
      return field.value;
    }

    return;
  };

  // #region Validation

  get issues(): Issue[] {
    return this.#issues.get();
  }

  get ignoreNativeValidation(): boolean {
    return this.#config.ignoreNativeValidation;
  }

  handleValidation = async (event: Event): Promise<void> => {
    if (event.type === this.#config.validateOn) {
      const result = await this.validate();

      this.#config.validated?.(event.type, result);
    }
  };

  validate = async (): Promise<ValidationResult<Record<string, unknown>>> => {
    const issues: Issue[] = this.#validateNativeOnUnregisteredFields();
    const data = { ...this.#getFormData(), ...this.#getFieldData() } as FormOutput<DATA>;

    if (isValidationSchema(this.#config.validate)) {
      issues.push(
        // eslint-disable-next-line unicorn/no-await-expression-member
        ...(((await validateSchema(data, this.#config.validate)).issues ?? []) as Issue[])
      );
    } else {
      issues.push(...transformValidationResponse((await this.#config.validate?.({ data })) ?? []));
    }

    // validate fields
    for (const field of this.#fields.values()) {
      const result = await field.validate();

      if (!result.success) {
        issues.push(...result.issues);
      }
    }

    const normalizedIssues = this.#normalizeIssues(issues);

    this.#attachIssues(normalizedIssues);

    if (issues.length === 0) {
      return {
        success: true,
        value: data
      };
    }

    return {
      success: false,
      value: data,
      issues: normalizedIssues
    };
  };

  #normalizeIssues(issues: Issue[]) {
    return issues.map((i) => ({
      ...i,
      path: i.path ? i.path.map((segment) => normalizePathSegment(segment)) : undefined
    }));
  }

  #attachIssues(issues: Issue[]) {
    // attach issues to fields
    const issuesByField = Object.groupBy(
      issues
        .filter((i) => i.path !== undefined)
        .map((i) => ({
          ...i,
          fieldName: transformSchemaPath(i.path) as string
        })),
      ({ fieldName }) => fieldName
    );

    for (const [fieldName, fieldIssues] of Object.entries(issuesByField)) {
      if (this.#fields.has(fieldName)) {
        const field = this.#fields.get(fieldName) as Field<DATA>;

        field.setIssues(fieldIssues as Issue[]);
      }
    }

    // attach issues to form
    const formIssues = issues.filter((i) => !i.path);

    this.#issues.set(formIssues);
  }

  #validateNativeOnUnregisteredFields() {
    if (!this.#element || this.ignoreNativeValidation) {
      return [];
    }

    if (this.#element.checkValidity()) {
      return [];
    }

    const issues: Issue[] = [];

    for (const el of this.#element.elements) {
      if (isFormFieldElement(el) && !this.#fields.has(el.name)) {
        const issue = validateNativeField(el) as Issue | undefined;

        if (issue) {
          issues.push(issue);
        }
      }
    }

    return transformValidationResponse(issues);
  }

  /**
   * Return the event type that will be listened on for dynamic validation (i.e. *before* submitting)
   */
  get fieldValidationEvent(): ValidationMode {
    const { validateOn } = this.#config;

    return validateOn === 'submit'
      ? // no need for dynamic validation, as validation always happens on submit
        'off'
      : validateOn;
  }

  /**
   * Return the event type that will be listened on for dynamic *re*validation, i.e. updating the validation status of a field that has been previously marked as invalid
   */
  get fieldRevalidationEvent(): ValidationMode {
    const { validateOn, revalidateOn } = this.#config;

    // no need for dynamic validation, as validation always happens on submit
    if (revalidateOn === 'submit') {
      return 'off';
    }

    // when validation happens more frequently than revalidation, then we can ignore revalidation, because the validation handler will already cover us
    const coveredByValidation =
      validateOn === 'input' ||
      (validateOn === 'change' && revalidateOn === 'focusout') ||
      validateOn === revalidateOn;

    return coveredByValidation ? 'off' : revalidateOn;
  }
}

export function createForm<DATA extends UserData = UserData>(
  config: FormConfig<DATA> = {}
): FormAPI<DATA> {
  return new Form(config);
}
