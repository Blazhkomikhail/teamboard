type FormState = { error?: string } | undefined;

interface IAuthFormProps {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  submitLabel: string;
}

export type {
  IAuthFormProps,
};
