import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ALL_APP_ROUTES,
  isRouteAllowed,
  tabNavigationForRole,
  tabsForRole,
} from "../../mobile/src/lib/roles";
import { ROLES } from "../../mobile/src/lib/api";

// Exercise the installed Expo router, including registered hidden screens.
const require = createRequire(import.meta.url);
const { TabRouter } = require("../../mobile/node_modules/expo-router/build/react-navigation/routers/TabRouter.js") as
  typeof import("../../mobile/node_modules/expo-router/build/react-navigation/routers/TabRouter");
const options = {
  routeNames: [...ALL_APP_ROUTES],
  routeParamList: {},
  routeGetIdList: {},
};

describe("mobile Android tab Back", () => {
  it("connects the role navigation policy to the real Tabs navigator", () => {
    const layout = readFileSync("mobile/src/app/(app)/_layout.tsx", "utf8");
    expect(layout).toMatch(/<Tabs\s+\{\.\.\.tabNavigationForRole\(role\)\}/);
  });

  it.each([
    ROLES.FIELD_OPERATOR,
    ROLES.COLLECTOR,
    ROLES.TENANT_ADMIN,
    ROLES.OFFICE_OPERATOR,
    ROLES.CUSTOMER,
  ])("%s never returns to an unvisited hidden tab", (role) => {
    const router = TabRouter(tabNavigationForRole(role));
    let state = router.getInitialState(options);
    expect(isRouteAllowed(state.routes[state.index].name, role)).toBe(true);
    const initial = state.routes[state.index].name;
    for (const tab of tabsForRole(role)) {
      const name = tab.href.split("/").pop()!;
      if (name === initial) continue;
      state = router.getRehydratedState(router.getStateForAction(state, { type: "NAVIGATE", payload: { name } }, options)!, options);
      const back = router.getRehydratedState(router.getStateForAction(state, { type: "GO_BACK" }, options)!, options);
      expect(back.routes[back.index].name).toBe(initial);
      expect(isRouteAllowed(back.routes[back.index].name, role)).toBe(true);
      state = back;
    }
    expect(router.getStateForAction(state, { type: "GO_BACK" }, options)).toBeNull();
  });

  it("returns from a field tool to Cabinets, then Tasks", () => {
    const router = TabRouter(tabNavigationForRole(ROLES.FIELD_OPERATOR));
    let state = router.getInitialState(options);
    for (const name of ["scan", "meter-scan"]) {
      state = router.getRehydratedState(router.getStateForAction(state, { type: "NAVIGATE", payload: { name } }, options)!, options);
    }
    for (const expected of ["scan", "tasks"]) {
      state = router.getRehydratedState(router.getStateForAction(state, { type: "GO_BACK" }, options)!, options);
      expect(state.routes[state.index].name).toBe(expected);
    }
  });
});
