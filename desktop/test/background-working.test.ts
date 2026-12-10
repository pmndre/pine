import assert from "node:assert/strict";
import { test } from "node:test";
import { isWorkingBackground } from "../src/standing.ts";

test("isWorkingBackground treats finite background commands and open-step servers as active, while parked servers stay quiet", () => {
	assert.equal(isWorkingBackground({ ports: [] }, false), true, "finite script with no step list is active");
	assert.equal(isWorkingBackground({ ports: [] }, true), true, "finite script mid-step-list is active");
	assert.equal(isWorkingBackground({ ports: [5173] }, true), true, "port-listening background job with an in-progress step stays active");
	assert.equal(isWorkingBackground({ ports: [5173] }, false), false, "parked port-listening server with no in-progress step stays quiet");
	assert.equal(isWorkingBackground({}, false), true, "missing ports defaults to active");
});
