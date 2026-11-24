"use client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { api } from "@/lib/api/client";
import { settingsSchema } from "@/lib/validation";
import type { Settings as Config } from "@/types";
import { PageTitle, Failure, Loading } from "@/components/ui/common";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
export function Settings() {
  const query = useQuery({ queryKey: ["settings"], queryFn: api.settings });
  return (
    <>
      <PageTitle
        tag="System"
        title="Settings"
        subtitle="Configure workspace preferences and directory pagination."
      />
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <Failure error={query.error} retry={() => query.refetch()} />
      ) : (
        <SettingsForm config={query.data} />
      )}
    </>
  );
}
function SettingsForm({ config }: { config: Config }) {
  const cache = useQueryClient();
  const router = useRouter();
  const f = useForm({
    resolver: zodResolver(settingsSchema),
    defaultValues: config,
  });
  const m = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: (v) => {
      cache.setQueryData(["settings"], v);
      router.refresh();
      void cache.invalidateQueries({ queryKey: ["records"] });
    },
  });
  return (
    <form
      className="card form-card stack"
      onSubmit={f.handleSubmit((v) => m.mutate(v))}
    >
      <Field
        label="Workspace name"
        {...f.register("workspace")}
        error={f.formState.errors.workspace?.message}
      />
      <Field
        label="Records per page"
        type="number"
        min={5}
        max={50}
        {...f.register("pageSize", { valueAsNumber: true })}
        error={f.formState.errors.pageSize?.message}
      />
      <Button disabled={m.isPending}>Save settings</Button>
      {m.error && <Failure error={m.error} />}{" "}
      {m.isSuccess && <p role="status">Workspace preferences saved.</p>}
    </form>
  );
}
