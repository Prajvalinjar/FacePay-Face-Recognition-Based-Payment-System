"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type { Person } from "@/types";
import { api } from "@/lib/api/client";
import { profileSchema } from "@/lib/validation";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { PageTitle, Failure } from "@/components/ui/common";
export function Profile({ me }: { me: Person }) {
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: me.name, phone: me.phone },
  });
  const save = useMutation({
    mutationFn: api.profile,
    onSuccess: () => router.refresh(),
  });
  return (
    <>
      <PageTitle
        tag="Account"
        title="My profile"
        subtitle="Keep your contact information up to date."
      />
      <form
        className="card form-card stack"
        noValidate
        onSubmit={form.handleSubmit((v) => save.mutate(v))}
      >
        <Field label="User ID" readOnly value={me.id} />
        <Field label="Email address" readOnly value={me.email} />
        <Field
          label="Full name"
          {...form.register("name")}
          error={form.formState.errors.name?.message}
        />
        <Field
          label="Phone number"
          type="tel"
          {...form.register("phone")}
          error={form.formState.errors.phone?.message}
        />
        {save.error && <Failure error={save.error} />}
        <Button disabled={save.isPending}>Save profile</Button>
        {save.isSuccess && <p role="status">Profile updated.</p>}
      </form>
    </>
  );
}
