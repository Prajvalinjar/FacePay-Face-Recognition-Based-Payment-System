"use client";
import { useRef, useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  X,
  SlidersHorizontal,
  SquarePen,
  Eye,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { api } from "@/lib/api/client";
import { titles, statuses } from "@/lib/config";
import { name, email } from "@/lib/validation";
import { dateText } from "@/lib/utils";
import {
  PageTitle,
  Failure,
  Empty,
  Badge,
} from "@/components/ui/common";
import { DirectoryTableSkeleton } from "@/components/ui/skeletons";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { PendingStoreApprovals } from "@/features/admin/pending-store-approvals";
import { MerchantTerminalsSection } from "@/features/admin/merchant-terminals";
import type { Role, Resource, Item } from "@/types";
const singular: Record<Resource, string> = {
  users: "user",
  owners: "store owner",
  devices: "device",
  stores: "store",
  templates: "template",
  enrollments: "enrollment",
  identifications: "identification",
  audit: "event",
};
const subtitles: Record<Resource, string> = {
  users: "Manage registered identities and account access.",
  owners: "Review owner applications and manage access.",
  stores: "Manage store locations and ownership.",
  devices: "Manage registered scanners and their availability.",
  templates: "Review template versions and manage their status.",
  enrollments: "Track enrollment sessions and sample processing.",
  identifications: "Review recorded outcomes by identity, store, and device.",
  audit: "Review workspace changes and account activity.",
};
export function Directory({
  resource,
  role,
}: {
  resource: Resource;
  role: Role;
}) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Item | "new" | null>(null);
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.settings(),
    staleTime: 300_000,
    retry: false,
  });
  const pageSize = settingsQuery.data?.pageSize ?? 10;

  const data = useQuery({
    queryKey: ["records", role, resource, q, status, sort, page, pageSize],
    queryFn: () => {
      const params = new URLSearchParams({
        q,
        status,
        sort,
        page: String(page),
        size: String(pageSize),
      });
      return api.records(resource, params);
    },
    staleTime: 20_000,
    placeholderData: (prev) => prev,
  });
  const canEdit =
    (role === "admin" &&
      ["users", "owners", "stores", "devices", "templates"].includes(
        resource,
      )) ||
    (role === "store" && resource === "stores");
  const canAdd = canEdit && resource !== "templates";
  const label = singular[resource];
  const isLog = resource === "identifications";
  return (
    <>
      <PageTitle
        tag={
          role === "admin"
            ? "Administration"
            : role === "store"
              ? "Store workspace"
              : "User workspace"
        }
        title={titles[resource]}
        subtitle={subtitles[resource]}
      >
        {canAdd && (
          <Button onClick={() => setSelected("new")}>
            <Plus size={16} />
            Add {label}
          </Button>
        )}
      </PageTitle>
      {role === "admin" && resource === "stores" && (
        <>
          <PendingStoreApprovals />
          <MerchantTerminalsSection />
        </>
      )}
      <section className="card directory">
        <div className="filterbar">
          <label className="search">
            <Search size={17} />
            <input
              aria-label={"Search " + titles[resource]}
              placeholder={"Search " + titles[resource].toLowerCase() + "…"}
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
            />
          </label>
          <label className="select-icon">
            <SlidersHorizontal size={15} />
            <select
              aria-label="Filter status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
            >
              <option value="">All statuses</option>
              {statuses[resource].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <select
            aria-label="Sort records"
            value={sort}
            onChange={(e) => {
              setPage(1);
              setSort(e.target.value);
            }}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
        {data.isPending ? (
          <DirectoryTableSkeleton rows={6} />
        ) : data.error ? (
          <Failure error={data.error} retry={() => data.refetch()} />
        ) : !data.data.items.length ? (
          <Empty>No records match these filters.</Empty>
        ) : (
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Directory records"
          >
            <table>
              <thead>
                <tr>
                  <th>
                    {isLog
                      ? "Identity"
                      : resource === "audit"
                        ? "Event"
                        : "Name"}
                  </th>
                  <th>{isLog ? "Store" : "Details"}</th>
                  <th>Status</th>
                  <th>Recorded (IST)</th>
                  <th>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.data.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      <small className="cell-id">{r.id}</small>
                    </td>
                    <td>{r.detail}</td>
                    <td>
                      <Badge value={r.status} />
                    </td>
                    <td>{dateText(r.created, true)}</td>
                    <td>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={(canEdit ? "Edit " : "View ") + r.name}
                        onClick={() => setSelected(r)}
                      >
                        {canEdit ? <SquarePen size={16} /> : <Eye size={16} />}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.data && (
          <footer className="pagination">
            <span>{data.data.total} records</span>
            <div>
              <Button
                size="icon"
                variant="outline"
                aria-label="Previous page"
                disabled={data.data.page <= 1}
                onClick={() => setPage(data.data.page - 1)}
              >
                <ChevronLeft size={16} />
              </Button>
              <span>
                Page {data.data.page} of {data.data.pages}
              </span>
              <Button
                size="icon"
                variant="outline"
                aria-label="Next page"
                disabled={data.data.page >= data.data.pages}
                onClick={() => setPage(data.data.page + 1)}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
          </footer>
        )}
      </section>
      {selected && (
        <RecordDialog
          role={role}
          resource={resource}
          item={selected === "new" ? undefined : selected}
          editable={canEdit}
          close={() => setSelected(null)}
        />
      )}
    </>
  );
}
function RecordDialog({
  resource,
  role,
  item,
  editable,
  close,
}: {
  resource: Resource;
  role: Role;
  item?: Item;
  editable: boolean;
  close: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  useEffect(() => {
    const el = modal.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  const account = resource === "users" || resource === "owners";
  const association =
    resource === "devices"
      ? "stores"
      : resource === "stores" && role === "admin"
        ? "owners"
        : null;
  const related = useQuery({
    queryKey: ["record-options", association],
    enabled: !!association,
    queryFn: async () => {
      const params = new URLSearchParams({ size: "100", sort: "name" });
      const first = await api.records(association!, params);
      const all = [...first.items];
      for (let page = 2; page <= first.pages; page++) {
        params.set("page", String(page));
        all.push(...(await api.records(association!, params)).items);
      }
      return Array.from(new Map(all.filter((x) => Boolean(x?.id)).map((x) => [x.id, x])).values());
    },
  });
  const schema = z.object({
    name,
    detail: account
      ? email
      : z.string().trim().min(2, "Enter a description.").max(150),
    status: z.string().min(1),
    association: association
      ? z.string().min(1, "Choose an associated record.")
      : z.string(),
  });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: item?.name || "",
      detail: item?.detail || "",
      status: item?.status || "Active",
      association:
        (resource === "devices" ? item?.storeId : item?.userId) || "",
    },
  });
  const save = useMutation({
    mutationFn: (v: z.infer<typeof schema>) =>
      api.saveRecord(
        resource,
        {
          name: v.name,
          detail: v.detail,
          status: v.status,
          ...(association === "stores"
            ? { storeId: v.association }
            : association === "owners"
              ? { userId: v.association }
              : {}),
        },
        item?.id,
      ),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["records"] }),
        cache.invalidateQueries({ queryKey: ["dashboard"] }),
        cache.invalidateQueries({ queryKey: ["record-options"] }),
        cache.invalidateQueries({ queryKey: ["store-active-devices"] }),
      ]);
      close();
    },
  });
  return (
    <dialog
      ref={modal}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!save.isPending) close();
      }}
    >
      <div className="dialog-head">
        <h2 id="dialog-title">
          {editable ? (item ? "Edit " : "Add ") : "View "}
          {singular[resource]}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close dialog"
          disabled={save.isPending}
          onClick={close}
        >
          <X size={18} />
        </Button>
      </div>
      {editable ? (
        <form
          className="stack"
          noValidate
          onSubmit={form.handleSubmit((v) => save.mutate(v))}
        >
          <Field
            label="Name"
            {...form.register("name")}
            readOnly={resource === "templates"}
            error={form.formState.errors.name?.message}
          />
          <Field
            label={
              account
                ? "Email address"
                : resource === "stores"
                  ? "Location"
                  : "Description"
            }
            type={account ? "email" : "text"}
            {...form.register("detail")}
            readOnly={resource === "templates"}
            error={form.formState.errors.detail?.message}
          />
          {association && (
            <>
              <label className="field">
                {association === "owners" ? "Store owner" : "Assigned store"}
                <select
                  aria-invalid={!!form.formState.errors.association}
                  {...form.register("association")}
                >
                  <option value="">Select…</option>
                  {related.data?.map((x, idx) => (
                    <option key={`rel-rec-${x.id}-${idx}`} value={x.id}>
                      {x.name} · {x.id}
                    </option>
                  ))}
                </select>
              </label>
              {form.formState.errors.association && (
                <p role="alert">{form.formState.errors.association.message}</p>
              )}
              {related.error && (
                <Failure
                  error={related.error}
                  retry={() => related.refetch()}
                />
              )}
            </>
          )}
          <label className="field">
            Status
            <select disabled={role === "store"} {...form.register("status")}>
              {statuses[resource].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {item?.version && <p>Template version {item.version}</p>}
          {account && !item && (
            <p className="hint">
              The new account can set a password through the reset flow.
            </p>
          )}
          {save.error && <Failure error={save.error} />}
          <div className="actions">
            <Button
              disabled={
                save.isPending ||
                (!!association && (related.isPending || related.isError))
              }
            >
              Save record
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={close}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        item && (
          <dl className="details">
            {Object.entries({
              ID: item.id,
              Name: item.name,
              Details: item.detail,
              Status: item.status,
              "User ID": item.userId,
              "Store ID": item.storeId,
              "Device ID": item.deviceId,
              "Match score": item.score,
              "Recorded (IST)": dateText(item.created, true),
            })
              .filter(([, v]) => v !== undefined)
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
        )
      )}
    </dialog>
  );
}
