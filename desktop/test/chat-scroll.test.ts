import assert from "node:assert/strict";
import { test } from "node:test";
import {
	ANCHOR_TOP_INSET,
	clampSpacerForFreeScroll,
	computeAnchorScrollTop,
	computeBottomGap,
	computeScrollEdges,
	computeSpacerHeight,
	computeTargetForMessage,
	easeOutCubic,
	SCROLL_EDGE_THRESHOLD,
} from "../src/lib/chat-scroll.ts";

test("top mode: spacer brings a newly sent message to the top on both short and long threads", () => {
	// Short thread (first turn in a brand-new conversation, below viewport height).
	const shortSpacer = computeSpacerHeight({
		anchorOffsetTop: 250,
		topInset: ANCHOR_TOP_INSET,
		viewportHeight: 800,
		contentHeight: 358,
	});
	const shortTarget = computeAnchorScrollTop(250, ANCHOR_TOP_INSET);
	assert.equal(shortTarget, 222);
	assert.equal(shortSpacer, 664);
	// Resulting max scrollTop equals targetTop exactly.
	assert.equal(358 + shortSpacer - 800, shortTarget);

	// Long thread (many turns already above the new message).
	const longSpacer = computeSpacerHeight({
		anchorOffsetTop: 2940,
		topInset: ANCHOR_TOP_INSET,
		viewportHeight: 800,
		contentHeight: 3048,
	});
	const longTarget = computeAnchorScrollTop(2940, ANCHOR_TOP_INSET);
	assert.equal(longTarget, 2912);
	assert.equal(longSpacer, 664);
	assert.equal(3048 + longSpacer - 800, longTarget);
});

test("top mode: spacer shrinks 1:1 as answer streams and stays at 0 without teleporting on overflow", () => {
	const viewportHeight = 800;
	const anchorOffsetTop = 2940;
	const targetTop = computeAnchorScrollTop(anchorOffsetTop, ANCHOR_TOP_INSET);
	let scrollTop = targetTop;

	// Answer grows from 0px to 1200px in 100px increments.
	for (let answerHeight = 0; answerHeight <= 1200; answerHeight += 100) {
		const contentHeight = 3048 + answerHeight;
		const spacer = computeSpacerHeight({ anchorOffsetTop, topInset: ANCHOR_TOP_INSET, viewportHeight, contentHeight });
		const totalScrollHeight = contentHeight + spacer;
		const maxScrollTop = Math.max(0, totalScrollHeight - viewportHeight);

		// ScrollTop remains valid and pinned at targetTop through every step (never clamped, never teleported).
		assert.ok(maxScrollTop >= scrollTop, `maxScrollTop (${maxScrollTop}) must allow scrollTop (${scrollTop})`);
		if (contentHeight < targetTop + viewportHeight) {
			assert.equal(spacer, targetTop + viewportHeight - contentHeight);
			assert.equal(maxScrollTop, targetTop);
		} else {
			assert.equal(spacer, 0);
			assert.ok(maxScrollTop >= targetTop);
		}
		// Edges: scroll-to-end button stays hidden while only spacer is below, and appears once real content overflows.
		const edges = computeScrollEdges({
			scrollHeight: totalScrollHeight,
			spacerHeight: spacer,
			clientHeight: viewportHeight,
			scrollTop,
		});
		const realOverflow = contentHeight - viewportHeight - scrollTop;
		assert.equal(edges.end, realOverflow > SCROLL_EDGE_THRESHOLD);
	}
	assert.equal(scrollTop, targetTop);
});

test("top mode: Checkpoint mounting above anchored turn shifts spacer and anchor target cleanly", () => {
	const viewportHeight = 800;
	const beforeAnchorTop = 2940;
	const beforeContentHeight = 3200;
	const checkpointHeight = 36;

	const beforeTarget = computeAnchorScrollTop(beforeAnchorTop, ANCHOR_TOP_INSET);
	const beforeSpacer = computeSpacerHeight({
		anchorOffsetTop: beforeAnchorTop,
		topInset: ANCHOR_TOP_INSET,
		viewportHeight,
		contentHeight: beforeContentHeight,
	});

	// Checkpoint mounts above the owner message, pushing both anchorOffsetTop and contentHeight down by 36px.
	const afterAnchorTop = beforeAnchorTop + checkpointHeight;
	const afterContentHeight = beforeContentHeight + checkpointHeight;
	const delta = afterAnchorTop - beforeAnchorTop;
	const compensatedScrollTop = beforeTarget + delta;

	const afterSpacer = computeSpacerHeight({
		anchorOffsetTop: afterAnchorTop,
		topInset: ANCHOR_TOP_INSET,
		viewportHeight,
		contentHeight: afterContentHeight,
	});

	assert.equal(afterSpacer, beforeSpacer);
	assert.equal(compensatedScrollTop, computeAnchorScrollTop(afterAnchorTop, ANCHOR_TOP_INSET));
	assert.equal(afterAnchorTop - compensatedScrollTop, ANCHOR_TOP_INSET);
});

test("free scroll: clampSpacerForFreeScroll releases spacer smoothly without snapping scrollTop", () => {
	const viewportHeight = 800;
	const contentHeight = 3048;
	let spacer = 664; // anchored at scrollTop = 2912

	// User scrolls upward gradually from 2912 down to 1800.
	for (const scrollTop of [2800, 2600, 2400, 2248, 2000, 1800]) {
		spacer = clampSpacerForFreeScroll({
			currentSpacer: spacer,
			scrollTop,
			viewportHeight,
			contentHeight,
		});
		const maxScrollTop = Math.max(0, contentHeight + spacer - viewportHeight);
		assert.ok(maxScrollTop >= scrollTop, `scrollTop=${scrollTop} must never be clamped by maxScrollTop=${maxScrollTop}`);
	}
	// Once scrolled above contentHeight - viewportHeight (2248), spacer is completely gone.
	assert.equal(spacer, 0);

	// Short thread: returning to scrollTop = 0 resets spacer completely to 0 with no snap.
	assert.equal(
		clampSpacerForFreeScroll({ currentSpacer: 664, scrollTop: 0, viewportHeight: 800, contentHeight: 358 }),
		0,
	);
});

test("follow mode: bottom gap and scroll edges ignore spacer height", () => {
	assert.equal(computeBottomGap({ scrollHeight: 2000, spacerHeight: 0, clientHeight: 800, scrollTop: 1200 }), 0);
	assert.equal(computeBottomGap({ scrollHeight: 2000, spacerHeight: 0, clientHeight: 800, scrollTop: 1185 }), 15);
	assert.equal(computeBottomGap({ scrollHeight: 2000, spacerHeight: 0, clientHeight: 800, scrollTop: 1180 }), 20);

	assert.deepEqual(
		computeScrollEdges({ scrollHeight: 2000, spacerHeight: 0, clientHeight: 800, scrollTop: 1185 }),
		{ start: true, end: false },
	);
	assert.deepEqual(
		computeScrollEdges({ scrollHeight: 2000, spacerHeight: 0, clientHeight: 800, scrollTop: 1180 }),
		{ start: true, end: true },
	);
	assert.deepEqual(
		computeScrollEdges({ scrollHeight: 2000, spacerHeight: 0, clientHeight: 800, scrollTop: 0 }),
		{ start: false, end: true },
	);
	// When spacer makes scrollHeight exceed clientHeight but real content does not, end stays false.
	assert.deepEqual(
		computeScrollEdges({ scrollHeight: 1022, spacerHeight: 664, clientHeight: 800, scrollTop: 222 }),
		{ start: true, end: false },
	);
});

test("computeTargetForMessage aligns start, center, end, and nearest accurately in O(1)", () => {
	const base = { offsetTop: 1000, height: 100, viewportHeight: 800, scrollTop: 200 };
	assert.equal(computeTargetForMessage({ ...base, align: "start" }), 1000 - ANCHOR_TOP_INSET);
	assert.equal(computeTargetForMessage({ ...base, align: "end" }), 1000 + 100 - 800 + 24);
	// Center inside usable viewport (800 - 28 - 24 = 748; (748 - 100) / 2 = 324; 1000 - 28 - 324 = 648).
	assert.equal(computeTargetForMessage({ ...base, align: "center" }), 648);
	// Nearest when already visible stays put.
	assert.equal(computeTargetForMessage({ ...base, scrollTop: 500, align: "nearest" }), 500);
	// Nearest when below viewport scrolls down just enough to reveal end.
	assert.equal(computeTargetForMessage({ ...base, scrollTop: 100, align: "nearest" }), 324);
	// Nearest when above viewport scrolls up to start.
	assert.equal(computeTargetForMessage({ ...base, scrollTop: 1200, align: "nearest" }), 1000 - ANCHOR_TOP_INSET);
});

test("easeOutCubic is monotonic and bounded on [0, 1]", () => {
	assert.equal(easeOutCubic(-0.5), 0);
	assert.equal(easeOutCubic(0), 0);
	assert.equal(easeOutCubic(1), 1);
	assert.equal(easeOutCubic(1.5), 1);
	let prev = 0;
	for (let i = 1; i <= 20; i++) {
		const v = easeOutCubic(i / 20);
		assert.ok(v > prev, `expected monotonic increase at step ${i}`);
		prev = v;
	}
	assert.ok(easeOutCubic(0.5) > 0.8);
});
