import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Input } from "@orbis/ui/input";
import { Textarea } from "@orbis/ui/textarea";
import { ArrowRight } from "@orbis/ui/icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@orbis/ui/tooltip";
import { useState } from "react";
import { avatars, type Profile, type ProfileFields } from "./api";
import { BotAvatar, avatarNames } from "./BotAvatar";

const presets: ProfileFields[] = [
  { name: "小满", avatar: "tide", role: "项目助理", instructions: "整理项目进展时，区分已验收、验证中和待核实的事项。每项结论附上出处。" },
  { name: "知夏", avatar: "sprout", role: "资料研究", instructions: "先对照来源，标记分歧和信息缺口。把事实和推测分开。" },
  { name: "墨墨", avatar: "ink", role: "文档编辑", instructions: "保留原文的事实与语气，删掉重复表达。需要我决定的地方单独列出。" },
];

type Props = {
  initial?: Profile;
  busy: boolean;
  first?: boolean;
  onSave: (fields: ProfileFields) => void;
};

export function BotProfileForm({ initial, busy, first, onSave }: Props) {
  const [fields, setFields] = useState<ProfileFields>(() => initial
    ? { name: initial.name, role: initial.role, instructions: initial.instructions, avatar: initial.avatar }
    : first ? presets[0] : { name: "", role: "", instructions: "", avatar: "tide" });
  function choose(preset: ProfileFields) {
    // Changing a template should never discard text the owner has written.
    setFields(previous => ({
      name: !previous.name || presets.some(p => p.name === previous.name) ? preset.name : previous.name,
      instructions: !previous.instructions || presets.some(p => p.instructions === previous.instructions) ? preset.instructions : previous.instructions,
      role: preset.role,
      avatar: preset.avatar,
    }));
  }
  return <form className="grid min-w-0 gap-5" onSubmit={event => {
    event.preventDefault();
    if (!busy && fields.name.trim()) onSave(fields);
  }}>
    {first && <header className="flex flex-col items-center gap-4">
      <BotAvatar avatar={fields.avatar} className="size-20" />
      <h1 className="text-center text-2xl font-semibold tracking-tight">创建你的第一个 Bot</h1>
    </header>}
    <fieldset disabled={busy} className="grid min-w-0 gap-4">
      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="选择头像">
        {avatars.map(avatar => <Tooltip key={avatar}>
          <TooltipTrigger render={
            <Button type="button" variant="ghost" size="icon-xl" className={cn("size-11 rounded-full", avatar === fields.avatar && "bg-info ring-2 ring-info-foreground")}
              aria-label={avatarNames[avatar]} aria-pressed={avatar === fields.avatar} onClick={() => setFields({ ...fields, avatar })}>
              <BotAvatar avatar={avatar} className="size-8" />
            </Button>
          } />
          <TooltipContent>{avatarNames[avatar]}</TooltipContent>
        </Tooltip>)}
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-3 max-[420px]:grid-cols-1">
        <label className="grid min-w-0 gap-2 text-sm font-medium">名称
          <Input required maxLength={40} placeholder="给 Bot 取个名字" value={fields.name} onChange={e => setFields({ ...fields, name: e.target.value })} />
        </label>
        <label className="grid min-w-0 gap-2 text-sm font-medium">职责
          <Input maxLength={60} value={fields.role} placeholder="例如，项目助理" onChange={e => setFields({ ...fields, role: e.target.value })} />
        </label>
      </div>
      <label className="grid gap-2 text-sm font-medium">长期要求
        <Textarea className="min-h-24 max-h-48 resize-y text-sm font-normal leading-6" maxLength={4000} value={fields.instructions}
          placeholder="希望它怎样处理任务？" onChange={e => setFields({ ...fields, instructions: e.target.value })} />
      </label>
      {initial ? <span className="text-xs text-muted-foreground">修改后的要求只用于新任务。</span> :
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="职责模板">
          {presets.map(option => <Button key={option.role} variant="secondary" size="sm" type="button" aria-pressed={fields.role === option.role}
            className="rounded-full aria-pressed:bg-info aria-pressed:text-info-foreground" onClick={() => choose(option)}>{option.role}</Button>)}
        </div>}
    </fieldset>
    <Button type="submit" size="lg" disabled={busy || !fields.name.trim()} endIcon={!initial ? <ArrowRight /> : undefined}>
      {initial ? "保存修改" : "创建 Bot"}
    </Button>
  </form>;
}
