import { createElement, Fragment } from "react";
import { expect, it } from "vitest";
import Head from "./expoRouterHead";

it("ignores native document metadata and leaves provider children in the normal tree", () => {
  const metadata = createElement("title", null, "Tic Tac Toe");
  expect(Head({ children: metadata })).toBeNull();
  expect(Head.Provider).toBe(Fragment);
});
