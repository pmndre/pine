import { ChevronRightIcon, TriangleAlertIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemContent, ItemDescription, ItemFooter, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Kbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ScrollContent } from "@/components/scroll-content";
import { Printed } from "@/components/printed";
import type { Approval } from "./api.ts";
import { approvalHeadline, moreCountLabel, resolveApprovalDetails } from "./approval-view.ts";
import { store } from "./model.ts";

/** A label that reads "name: what it is" or "NAME (what it is)" is its name and, under it, the rest. */
const labelParts = (label: string): [string, string] => {
	const m = label.match(/^([\w.-]+): ([\s\S]+)$/) ?? label.match(/^([\w.-]+) \(([\s\S]+)\)$/);
	return m ? [m[1], m[2]] : [label, ""];
};

/** Why pine asks, and what each yes would cover. */
function Why({ req }: { req: Approval }) {
	return (
		<>
			Why pine is asking: {req.why}
			{req.holds ? <div>“Allow” covers {req.holds}, so pine will not ask about it again there.</div> : null}
			{req.remember ? <div>“Always here” stops asking about {req.remember} in this conversation.</div> : null}
			{!req.remember && !req.holds && !req.inputs?.length ? <div>pine asks about this each time. It has no “always” option.</div> : null}
		</>
	);
}

/** Structured approval content: a short headline, compact label/value facts, optional command/code, and a collapsible secondary block. */
export function ApprovalBody({ req }: { req: Approval }) {
	const details = resolveApprovalDetails(req);
	return (
		<div className="flex min-w-0 flex-col gap-2.5 select-text">
			<p className="font-medium text-foreground wrap-anywhere">{details.headline}</p>
			{details.facts?.length ? (
				<Item variant="muted" size="sm">
					<ItemContent className="min-w-0">
						<dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5">
							{details.facts.map((f, i) => (
								<Fragment key={`${f.label}-${i}`}>
									<dt className="text-muted-foreground">{f.label}</dt>
									<dd className="min-w-0 wrap-anywhere text-foreground">
										{f.mono ? <code className="font-mono">{f.value}</code> : f.value}
									</dd>
								</Fragment>
							))}
						</dl>
					</ItemContent>
				</Item>
			) : null}
			{details.code ? <Printed sm text={details.code} /> : null}
			{details.more ? (
				<Collapsible>
					<Item variant="outline" size="sm">
						<CollapsibleTrigger render={<Item size="xs" className="group/more cursor-pointer p-0 text-start hover:bg-muted" render={<button type="button" />} />}>
							<ItemMedia variant="icon">
								<ChevronRightIcon className="transition-transform group-data-panel-open/more:rotate-90" />
							</ItemMedia>
							<ItemContent className="min-w-0">
								<ItemTitle>
									<span>{details.more.label}</span>
									<span className="text-faint">{moreCountLabel(details.more.text)}</span>
								</ItemTitle>
							</ItemContent>
						</CollapsibleTrigger>
						<CollapsibleContent className="w-full">
							{details.more.mono ? (
								<Printed sm text={details.more.text} />
							) : (
								<div className="max-h-56 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-foreground select-text">
									{details.more.text}
								</div>
							)}
						</CollapsibleContent>
					</Item>
				</Collapsible>
			) : null}
		</div>
	);
}

/** A request for the owner's approval. Values only the owner has are typed here and go straight to the daemon. */
export function ApprovalDialog({ req, position, total }: { req: Approval; position?: number; total?: number }) {
	const s = store;
	const fields = req.inputs ?? [];
	const [values, setValues] = useState<Record<string, string>>({});
	// An empty value is marked as missing once the owner tried to allow without it, not before.
	const [tried, setTried] = useState(false);
	const missing = (name: string) => tried && !values[name]?.trim();
	// The first value asked for, where there is one; past what is to be approved, which comes first.
	const first = useRef<HTMLInputElement>(null);
	const allow = (always = false) => {
		if (fields.length) {
			setTried(true);
			const empty = fields.find((f) => !values[f.name]?.trim());
			if (empty) return void document.getElementById(`ap-${empty.name}`)?.focus();
			return void s.decide(req.id, true, false, Object.fromEntries(fields.map((f) => [f.name, values[f.name].trim()])));
		}
		void s.decide(req.id, true, always);
	};
	useEffect(() => {
		if (fields.length) return;
		// Letters answer while nothing is to be typed, as in the terminal UI.
		const key = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			if (e.key === "a" || e.key === "y") allow();
			else if (e.key === "s" && req.remember) allow(true);
			else if (e.key === "d" || e.key === "n") void s.decide(req.id, false);
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [req.id]);
	return (
		<Dialog open onOpenChange={(open) => open || s.closeAsking()}>
			<DialogContent showCloseButton={false} initialFocus={fields.length ? first : true} className="sm:max-w-xl" data-dialog="approval" data-tool={req.tool} data-inputs={fields.length || undefined}>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2"><TriangleAlertIcon className="shrink-0 text-warn" /> {fields.length ? "Approval needed, plus something only you can provide" : "Approval needed"}</DialogTitle>
				</DialogHeader>
				<ScrollArea className="-mx-4 max-h-[50vh] min-w-0 wrap-break-word flex min-h-0 flex-col *:data-[slot=scroll-area-viewport]:scroll-fade">
					<ScrollContent className="flex flex-col gap-3 px-4 select-text">
					<div className="flex flex-wrap items-center gap-2 text-muted-foreground">
						<span>{req.agent}</span>
						{req.task ? <span className="text-faint">task #{req.task}</span> : null}
						<Badge variant="secondary">{req.tool}</Badge>
						{req.critical ? <Badge variant="destructive" data-mark="critical">critical</Badge> : null}
						{req.tainted ? <Badge variant="destructive" data-mark="tainted">after outside content</Badge> : null}
						{total && total > 1 ? <Badge variant="secondary" className="ml-auto" data-mark="queue">{position ?? 1} of {total} approvals waiting</Badge> : null}
					</div>
					<ApprovalBody req={req} />
					{/* Lines of their own inside it: a div, since the stock description is a paragraph. */}
					<DialogDescription render={<div className="flex flex-col gap-1" />}>
						<Why req={req} />
					</DialogDescription>
					{fields.length ? (
						<FieldGroup>
							{fields.map((f, i) => {
								const [name, about] = labelParts(f.label ?? f.name);
								return (
									<Field key={f.name} data-invalid={missing(f.name) || undefined}>
										<FieldLabel htmlFor={`ap-${f.name}`}>{name}{fields.length > 1 ? <span className="text-faint"> · {i + 1} of {fields.length}</span> : null}</FieldLabel>
										{about ? <FieldDescription>{about}</FieldDescription> : null}
										<Input id={`ap-${f.name}`} ref={i === 0 ? first : undefined} aria-invalid={missing(f.name) || undefined} type={f.secret !== false ? "password" : "text"} autoComplete="off" spellCheck={false} value={values[f.name] ?? ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && allow()} />
										{/* What becomes of the values, said once, under the last of them. */}
										{i === fields.length - 1 ? <FieldDescription>{fields.some((f) => f.secret !== false) ? "What you type stays hidden. It is saved in pine's .env file and never reaches the agent or the model." : "pine cannot allow this without it."}</FieldDescription> : null}
									</Field>
								);
							})}
						</FieldGroup>
					) : null}
					</ScrollContent>
				</ScrollArea>
				<DialogFooter>
					<Button variant="ghost" data-action="later" onClick={() => s.closeAsking()}>Later <Kbd>esc</Kbd></Button>
					<span className="min-w-0 flex-1" />
					<Button variant="destructive" data-action="deny" onClick={() => void s.decide(req.id, false)}>Deny{fields.length ? "" : <Kbd>d</Kbd>}</Button>
					{req.remember && !fields.length ? <Button variant="outline" data-action="always" onClick={() => allow(true)}>Always here <Kbd>s</Kbd></Button> : null}
					<Button data-action="allow" onClick={() => allow()}>{fields.length ? "Save and allow" : req.holds ? "Allow" : "Allow once"}{fields.length ? "" : <Kbd>a</Kbd>}</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** How long after something new has joined a list its yes to all waits: a press meant for what was there must not allow what has just come. */
const SETTLE_MS = 500;

/**
 * Several requests that a yes or a no answers, asked at once: a list with a row for each, closed until
 * the owner opens it. What a row warns of shows while it is closed. Allowed or denied all together, or
 * one at a time from an open row.
 */
export function ApprovalsDialog({ reqs, more = 0 }: { reqs: Approval[]; more?: number }) {
	const s = store;
	const newest = reqs[reqs.length - 1]?.id;
	const [settledAt, setSettledAt] = useState<string>();
	const settled = settledAt === newest;
	const [sending, setSending] = useState(false);
	const agents = new Set(reqs.map((r) => r.agent)).size > 1;
	const all = (allow: boolean) => {
		if (sending || (allow && !settled)) return;
		setSending(true);
		void s.decideAll(reqs, allow).finally(() => setSending(false));
	};
	useEffect(() => {
		const timer = window.setTimeout(() => setSettledAt(newest), SETTLE_MS);
		return () => window.clearTimeout(timer);
	}, [newest]);
	useEffect(() => {
		const key = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
			if (e.key === "a" || e.key === "y") all(true);
			else if (e.key === "d" || e.key === "n") all(false);
			else return;
			e.preventDefault();
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	});
	return (
		<Dialog open onOpenChange={(open) => open || s.closeAsking()}>
			<DialogContent showCloseButton={false} className="sm:max-w-xl" data-dialog="approvals">
				<DialogHeader>
					<DialogTitle className="flex flex-wrap items-center gap-2">
						<TriangleAlertIcon className="shrink-0 text-warn" />
						<span>{reqs.length === 1 ? "Approval needed" : `${reqs.length} approvals needed`}</span>
						{more > 0 ? <Badge variant="secondary" className="ml-auto" data-mark="queue">+{more} more waiting</Badge> : null}
					</DialogTitle>
					<DialogDescription>Open a row to read it in full, or to answer it by itself. “Allow all” allows every row once.</DialogDescription>
				</DialogHeader>
				<ScrollArea className="-mx-4 max-h-[50vh] min-w-0 wrap-break-word flex min-h-0 flex-col *:data-[slot=scroll-area-viewport]:scroll-fade">
					<ScrollContent>
						<ItemGroup className="px-4">
							{reqs.map((req) => <Row key={req.id} req={req} showAgent={agents} />)}
						</ItemGroup>
					</ScrollContent>
				</ScrollArea>
				<DialogFooter>
					<Button variant="ghost" data-action="later" onClick={() => s.closeAsking()}>Later <Kbd>esc</Kbd></Button>
					<span className="min-w-0 flex-1" />
					<Button variant="destructive" data-action="deny-all" disabled={sending} onClick={() => all(false)}>Deny all<Kbd>d</Kbd></Button>
					<Button data-action="allow-all" disabled={sending || !settled} onClick={() => all(true)}>Allow all<Kbd>a</Kbd></Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** One request of the list: what it is and what it warns of, and under that, once opened, all that the dialog of one shows. */
function Row({ req, showAgent }: { req: Approval; showAgent: boolean }) {
	const s = store;
	return (
		<Collapsible role="listitem" data-approval={req.id} data-tool={req.tool}>
			<Item variant="outline" size="sm">
				<CollapsibleTrigger render={<Item size="xs" className="group/row cursor-pointer p-0 text-start hover:bg-muted" render={<button type="button" />} />}>
					<ItemMedia variant="icon">
						<ChevronRightIcon className="transition-transform group-data-panel-open/row:rotate-90" />
					</ItemMedia>
					<ItemContent className="min-w-0">
						<ItemTitle>
							<Badge variant="secondary">{req.tool}</Badge>
							{showAgent ? <span className="text-muted-foreground">{req.agent}</span> : null}
							{req.critical ? <Badge variant="destructive" data-mark="critical">critical</Badge> : null}
							{req.tainted ? <Badge variant="destructive" data-mark="tainted">after outside content</Badge> : null}
							{req.holds ? <Badge variant="secondary" data-mark="holds">for {req.holds}</Badge> : null}
						</ItemTitle>
						{/* Short headline so a closed row is immediately scannable. */}
						<ItemDescription>{approvalHeadline(req)}</ItemDescription>
					</ItemContent>
				</CollapsibleTrigger>
				<CollapsibleContent className="w-full">
					<div className="flex flex-col gap-3 select-text">
						{req.task ? <div className="text-faint">{req.agent}, task #{req.task}</div> : null}
						<ApprovalBody req={req} />
						<div className="text-muted-foreground"><Why req={req} /></div>
						<ItemFooter className="justify-end">
							<Button size="sm" variant="destructive" data-action="deny" onClick={() => void s.decide(req.id, false)}>Deny</Button>
							{req.remember ? <Button size="sm" variant="outline" data-action="always" onClick={() => void s.decide(req.id, true, true)}>Always here</Button> : null}
							<Button size="sm" data-action="allow" onClick={() => void s.decide(req.id, true)}>{req.holds ? "Allow" : "Allow once"}</Button>
						</ItemFooter>
					</div>
				</CollapsibleContent>
			</Item>
		</Collapsible>
	);
}
