import { Checkbox } from "@orbis/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@orbis/ui/radio-group";
import { Progress, ProgressValue } from "@orbis/ui/progress";
import { Spinner } from "@orbis/ui/spinner";
import { useQuery } from "@tanstack/react-query";
import { imageDataURL } from "../../shared/api/blob";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@orbis/ui/avatar";
import { Badge } from "@orbis/ui/badge";
import { cn } from "@orbis/ui/cn";
import { sheetActionClassName, sheetMutedClassName } from "./sheet-chrome";
import { reportError } from "../../shared/api/request-feedback";
import { Paperclip, Star, X } from "@orbis/ui/icons";
import { memo, useEffect, useId, useRef, useState } from "react";
import {
  apiBlobRequest,
  apiRequest,
  workspacePath,
} from "../../shared/api/api-client";
import {
  authRequestOptions,
  useOptionalAuthRequest,
  type AuthRequestOptions,
} from "../../shared/auth/use-auth-request";
import { Button } from "@orbis/ui/button";

import { Combobox } from "@orbis/ui/combobox";
import { Input } from "@orbis/ui/input";
import { parseFileReference, uploadManagedFile } from "../files/managed-files";
import { KINDS, cellText, type Field, type Value } from "./model";
import { EmailInput } from "./EmailInput";
import { ProgressControl, RatingControl } from "./CellControls";

const MAX_CELL_ATTACHMENTS = 3;
const MAX_AUTOMATIC_IMAGE_BYTES = 1 << 20;
const ATTACHMENT_EDITOR_PAGE_SIZE = 8;
const MAX_FIELD_ATTACHMENTS = 100;

const attachmentsClassName = "sheet-attachments flex items-center gap-1.5 overflow-hidden";
const ratingClassName = "inline-flex items-center gap-1 text-(--status-warning)";
const choiceListClassName = "flex max-h-60 flex-col gap-3 overflow-auto py-2 [&_label]:flex [&_label]:items-center [&_label]:gap-2.5 [&_label]:font-normal";

const PERSON_COLORS = ["blue", "green", "amber", "purple", "pink"] as const;
function personColor(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++)
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return PERSON_COLORS[Math.abs(hash) % PERSON_COLORS.length];
}
function MemberPhoto({ id, asset }: { id: string; asset: string }) {
  const auth = useOptionalAuthRequest();
  const photo = useQuery({
    queryKey: ["sheet-member-avatar", auth?.workspaceId, id, asset],
    enabled: Boolean(auth?.workspaceId),
    staleTime: 5 * 60_000,
    retry: false,
    meta: { silent: true },
    queryFn: async ({ signal }) => {
      await Promise.resolve();
      signal.throwIfAborted();
      const data = await apiBlobRequest(workspacePath(auth!, `/members/${encodeURIComponent(id)}/avatar`),
        { ...authRequestOptions(auth!), signal, feedback: { error: false } });
      return imageDataURL(data);
    },
  });
  return photo.data ? <AvatarImage src={photo.data} alt="" draggable={false} /> : null;
}
type Person = { id: string; label: string; avatar_asset_id?: string | null };

function PersonAvatar({ id, label, avatar_asset_id }: Person) {
  return (
    <Avatar size="sm" aria-hidden="true">
      {avatar_asset_id && <MemberPhoto id={id} asset={avatar_asset_id} />}
      <AvatarFallback style={{ backgroundColor: `var(--sheet-ink-${personColor(id)})`, color: "var(--card)" }}>
        {[...label][0]?.toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}

export function PersonChip(person: Person) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <PersonAvatar {...person} />
      <span className="sheet-person-name truncate">{person.label}</span>
    </span>
  );
}

const MAX_VISIBLE_PEOPLE = 3;

function PeopleGroup({ people }: { people: Person[] }) {
  const names = people.map(person => person.label).join("、");
  const more = people.length - MAX_VISIBLE_PEOPLE;
  return (
    <AvatarGroup role="img" aria-label={names} title={names} className="sheet-people-group items-center @max-[100px]:-space-x-3">
      {people.slice(0, MAX_VISIBLE_PEOPLE).map(person => <PersonAvatar key={person.id} {...person} />)}
      {more > 0 && <AvatarGroupCount className="text-[11px] font-medium tabular-nums">+{more}</AvatarGroupCount>}
    </AvatarGroup>
  );
}

/** 单选、多选和分组共用字段选项本身的颜色。 */
export function OptionBadge({ label, color }: Pick<Field["options"][number], "label" | "color">) {
  return (
    <Badge variant="secondary" className="sheet-tag min-w-0 max-w-full shrink transition-none" title={label}
      style={{ backgroundColor: `var(--sheet-${color}, var(--sheet-gray))`, color: `var(--sheet-ink-${color}, var(--foreground))` }}>
      <span className="truncate">{label}</span>
    </Badge>
  );
}

export function Attachment({
  id,
  image = false,
  compact = false,
}: {
  id: string;
  compact?: boolean;
  image?: boolean;
}) {
  const auth = useOptionalAuthRequest(),
    [file, setFile] = useState<{ filename: string; size_bytes: number }>(),
    [url, setUrl] = useState("");
  useEffect(() => {
    if (!auth) return;
    const abort = new AbortController();
    let objectURL = "";
    setUrl("");
    void apiRequest(workspacePath(auth, `/assets/${id}`), {
      ...authRequestOptions(auth),
      signal: abort.signal,
    })
      .then(async (value) => {
        const metadata = value as { filename: string; size_bytes: number };
        if (abort.signal.aborted) return;
        setFile(metadata);
        // Large originals remain downloadable without decoding them during scrolling.
        if (image && metadata.size_bytes <= MAX_AUTOMATIC_IMAGE_BYTES) {
          const blob = await apiBlobRequest(
            workspacePath(auth, `/assets/${id}/content`),
            { ...authRequestOptions(auth), signal: abort.signal },
          );
          if (!abort.signal.aborted) {
            objectURL = URL.createObjectURL(blob);
            setUrl(objectURL);
          }
        }
      })
      .catch(() => {});
    return () => {
      abort.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [id, auth, image]);
  async function download() {
    if (!auth) return;
    const blob = await apiBlobRequest(
      workspacePath(auth, `/assets/${id}/content`),
      authRequestOptions(auth),
    );
    const u = URL.createObjectURL(blob),
      link = document.createElement("a");
    link.href = u;
    link.download = file?.filename ?? "附件";
    link.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  return (
    <Button
      size={compact ? "xs" : "sm"}
      className={cn(sheetActionClassName, "min-w-0 max-w-[min(150px,100%)] overflow-hidden whitespace-nowrap", !compact && "pointer-coarse:min-h-9")}
      onClick={() =>
        void download().catch((e) =>
          reportError(e),
        )
      }
      title={file?.filename ?? "附件"} variant="ghost"
    >
      {image && url ? (
        <img className={cn("rounded-sm object-cover", compact ? "h-5 w-7" : "h-6 w-9")} src={url} alt={file?.filename ?? "图片"} />
      ) : (
        <>
          <Paperclip size={13} />
          <span className="truncate">{file?.filename ?? "附件"}</span>
        </>
      )}
    </Button>
  );
}
export const CellValue = memo(function CellValue({
  field,
  value,
  interactive = false,
  expanded = false,
}: {
  field: Field;
  value?: Value;
  interactive?: boolean;
  expanded?: boolean;
}) {
  if (field.kind === "checkbox")
    return (
      <Checkbox
        className="after:inset-0 data-disabled:opacity-50"
        tabIndex={-1}
        checked={Boolean(value)}
        disabled={!interactive}
        readOnly
        aria-label={field.name}
      />
    );
  if (value == null) return null;
  if (field.kind === "select" || field.kind === "multi_select") {
    const ids = Array.isArray(value) ? value : [String(value)];
    return (
      <span className={cn("flex min-w-0 gap-1", expanded && "flex-wrap")}>
        {ids.map(id => {
          const option = field.options.find(item => item.id === id);
          return option ? <OptionBadge key={id} {...option} /> : null;
        })}
      </span>
    );
  }
  if (field.kind === "rating")
    return (
      <span className={ratingClassName} aria-label={`${value} 星`}>
        {Array.from({ length: 5 }, (_, i) => (
          <Star
            key={i}
            size={15}
            fill={i < Number(value) ? "currentColor" : "none"}
          />
        ))}
      </span>
    );
  if (field.kind === "progress") {
    const percent = Math.max(0, Math.min(100, Number(value)));
    const text = `${percent}%`;
    return (
      <Progress value={percent} getAriaValueText={() => text} aria-label={field.name}
        className="w-full flex-nowrap items-center gap-2 [&_[data-slot=progress-track]]:h-[5px] [&_[data-slot=progress-track]]:max-w-[100px] [&_[data-slot=progress-track]]:bg-accent [&_[data-slot=progress-indicator][data-complete]]:bg-(--status-success)">
        <ProgressValue className="order-last ml-0 text-xs">{() => text}</ProgressValue>
      </Progress>
    );
  }
  if (field.kind === "attachment" || field.kind === "image")
    return (
      <span className={cn(attachmentsClassName, expanded && "flex-wrap")}>
        {(value as string[]).slice(0, expanded ? undefined : MAX_CELL_ATTACHMENTS).map((id) => (
          <Attachment id={id} image={field.kind === "image"} compact={!expanded} key={id} />
        ))}
        {!expanded && (value as string[]).length > MAX_CELL_ATTACHMENTS && (
          <small className={sheetMutedClassName}>
            +{(value as string[]).length - MAX_CELL_ATTACHMENTS}
          </small>
        )}
      </span>
    );
  if (
    field.kind === "person" ||
    field.kind === "created_by" ||
    field.kind === "updated_by"
  ) {
    const ids = Array.isArray(value) ? value : [String(value)];
    const people = ids.map(id => field.options.find(o => o.id === id) ?? { id, label: "成员" });
    if (!people.length) return null;
    if (people.length === 1) return <PersonChip {...people[0]} />;
    if (!expanded) return <PeopleGroup people={people} />;
    return (
      <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
        {people.map(person => <PersonChip key={person.id} {...person} />)}
      </span>
    );
  }
  if (field.kind === "url")
    return (
      <a
        href={String(value)}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        {String(value)}
      </a>
    );
  return <span>{cellText(field, value)}</span>;
});
export function ValueEditor({
  field,
  value,
  onChange,
  onCommit,
  autoFocus = false,
  auth,
  publicMode = false,
  publicUpload,
}: {
  field: Field;
  value?: Value;
  onChange: (v: Value) => void;
  onCommit?: () => void;
  autoFocus?: boolean;
  auth?: AuthRequestOptions | null;
  publicMode?: boolean;
  publicUpload?: (file: File) => Promise<string>;
}) {
  const choiceId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const activeUpload = useRef<symbol | null>(null);
  const current = useRef({ field, value, onChange, workspaceId: auth?.workspaceId });
  current.current = { field, value, onChange, workspaceId: auth?.workspaceId };
  useEffect(() => () => { activeUpload.current = null; }, []);
  const [attachmentLimit, setAttachmentLimit] = useState(
    ATTACHMENT_EDITOR_PAGE_SIZE,
  );
  const [uploading, setUploading] = useState(false),
    [fileNames, setFileNames] = useState<Record<string, string>>({});
  if (KINDS[field.kind].system)
    return <CellValue field={field} value={value} />;
  if (field.kind === "select" && publicMode)
    return (
      <RadioGroup className={cn("sheet-radio-options", choiceListClassName)} aria-label={field.name} name={field.id} value={value ?? null} onValueChange={onChange}>
        {field.options.map(option => <label key={option.id} htmlFor={`${choiceId}-${option.id}`}>
          <RadioGroupItem id={`${choiceId}-${option.id}`} value={option.id} />
          {option.label}
        </label>)}
      </RadioGroup>
    );
  const checkboxItems = [
          { value: "", label: "请选择" },
          ...field.options.map((o) => ({ value: o.id, label: o.label })),
        ];
  if (field.kind === "select")
    return (
      <Combobox
        value={String(value ?? "")}
        onValueChange={v => { if (v === null) return; onChange(v || null); }}
        items={checkboxItems}
        label={field.name}
        size="sm"
      />
    );
  if (field.kind === "multi_select" || field.kind === "person")
    return (
      <div className={cn("sheet-multi-options", choiceListClassName)}>
        {field.options.map((o) => (
          <label key={o.id} htmlFor={`${choiceId}-${o.id}`}>
            <Checkbox id={`${choiceId}-${o.id}`}
              checked={Array.isArray(value) && value.includes(o.id)}
              onCheckedChange={checked => {
                const next = new Set(Array.isArray(value) ? value : []);
                if (checked) next.add(o.id);
                else next.delete(o.id);
                onChange([...next]);
              }}
            />
            {field.kind === "person" ? <PersonChip {...o} /> : o.label}
          </label>
        ))}
        {!field.options.length && <span>暂无可选人员</span>}
      </div>
    );
  if (field.kind === "attachment" || field.kind === "image")
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        <div className="sheet-attachments flex max-h-52 w-full flex-col gap-0.5 overflow-y-auto empty:hidden">
          {(Array.isArray(value) ? value : [])
            .slice(0, attachmentLimit)
            .map((id) => (
              <span key={id} className="flex min-w-0 items-center justify-between gap-1 [&>span]:truncate">
                {publicUpload && fileNames[id] ? (
                  <span>{fileNames[id]}</span>
                ) : (
                  <Attachment id={id} image={field.kind === "image"} />
                )}
                <Button className={sheetActionClassName}
                  size="icon-xs"
                  aria-label="移除附件"
                  onClick={() =>
                    onChange((value as string[]).filter((v) => v !== id))
                  } variant="ghost"
                >
                  <X size={12} />
                </Button>
              </span>
            ))}
        </div>
        {Array.isArray(value) && value.length > attachmentLimit && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setAttachmentLimit(attachmentLimit + ATTACHMENT_EDITOR_PAGE_SIZE)
            }
          >
            查看更多附件（{value.length - attachmentLimit}）
          </Button>
        )}
        <div className={cn("flex items-center gap-2", onCommit && "w-full justify-between")}>
          <Button size="sm" variant="secondary" className="pointer-coarse:min-h-9"
            disabled={!auth && !publicUpload} aria-disabled={uploading || undefined}
            onClick={() => { if (!uploading) fileInput.current?.click(); }} aria-busy={uploading || undefined}>
            {uploading ? <Spinner aria-hidden="true" /> : <Paperclip size={15} />}
            {field.kind === "image" ? "上传图片" : "添加附件"}
          </Button>
          {onCommit && <Button size="xs" className="pointer-coarse:min-h-9" disabled={uploading} onClick={onCommit}>
            完成
          </Button>}
        </div>
        <input
          ref={fileInput}
          hidden
          aria-label={field.name}
          type="file"
          accept={field.kind === "image" ? "image/*" : undefined}
          multiple
          disabled={(!auth && !publicUpload) || uploading}
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if ((!auth && !publicUpload) || activeUpload.current) return;
            const upload = Symbol("attachment-upload");
            activeUpload.current = upload;
            const isCurrent = () => activeUpload.current === upload &&
              current.current.field.id === field.id && current.current.field.kind === field.kind &&
              current.current.workspaceId === auth?.workspaceId;
            setUploading(true);

            try {
              const existing = Array.isArray(value) ? value : [];
              if (existing.length + files.length > MAX_FIELD_ATTACHMENTS)
                throw new Error(`每个字段最多 ${MAX_FIELD_ATTACHMENTS} 个附件`);
              for (const file of files) {
                const id = publicUpload
                  ? await publicUpload(file)
                  : parseFileReference(await uploadManagedFile(file, auth!))!;
                // 已关闭的编辑器不能将上传结果写入另一个正在编辑的单元格。
                if (!isCurrent()) return;
                const latest = current.current;
                const ids = [...(Array.isArray(latest.value) ? latest.value : []), id];
                latest.value = ids;
                setFileNames((old) => ({ ...old, [id]: file.name }));
                latest.onChange(ids);
              }
            } catch (err) {
              if (isCurrent()) reportError(err);
            } finally {
              if (activeUpload.current === upload) {
                activeUpload.current = null;
                setUploading(false);
              }
            }
          }}
        />

      </div>
    );
  if (field.kind === "checkbox")
    return (
      <Checkbox
        nativeButton render={<button type="button" />}
        autoFocus={autoFocus}
        aria-label={field.name}
        checked={Boolean(value)}
        onCheckedChange={onChange}
      />
    );
  if (field.kind === "rating")
    return <RatingControl field={field} value={value} onChange={onChange} />;
  if (field.kind === "progress")
    return <ProgressControl field={field} value={value} onChange={onChange} />;
  if (field.kind === "email")
    return <EmailInput label={field.name} size={publicMode ? "default" : "sm"} autoFocus={autoFocus}
      value={String(value ?? "")} onChange={next => onChange(next || null)} onBlur={onCommit} />;
  const date = field.kind === "datetime";
  const formatted =
    date && value != null
      ? new Date(Number(value) + 8 * 3600000)
          .toISOString()
          .slice(0, field.include_time ? 16 : 10)
      : String(value ?? "");
  return (
    <Input autoFocus={autoFocus} aria-label={field.name} placeholder="请输入" type={
        date
          ? field.include_time
            ? "datetime-local"
            : "date"
          : field.kind === "phone"
            ? "tel"
            : KINDS[field.kind].numeric
              ? "number"
              : "text"
      } value={formatted} maxLength={8192} size={publicMode ? "default" : "sm"} onChange={(e) => {
        const raw = e.target.value;
        onChange(
          !raw
            ? null
            : date
              ? Date.parse(
                  `${raw}${field.include_time ? "" : "T00:00:00"}+08:00`,
                )
              : KINDS[field.kind].numeric
                ? Number(raw)
                : raw,
        );
      }} onBlur={onCommit} />
  );
}
