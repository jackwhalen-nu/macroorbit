import { describe, expect, test } from "vitest";
import { parsePolicyFile } from "./bis";
import { parseDgbasCpiYoy } from "./dgbas";
import { ecbToUsdCrosses } from "./ecb";

describe("ECB euro reference rates → per-USD crosses", () => {
  const rows = [
    { CURRENCY: "USD", TIME_PERIOD: "2026-12-22", OBS_VALUE: "1.069" }, // USD per EUR
    { CURRENCY: "JPY", TIME_PERIOD: "2026-12-22", OBS_VALUE: "172.84" }, // JPY per EUR
    { CURRENCY: "GBP", TIME_PERIOD: "2026-12-22", OBS_VALUE: "0.8361" }, // GBP per EUR
    { CURRENCY: "JPY", TIME_PERIOD: "2026-12-21", OBS_VALUE: "172.0" }, // no USD that day → skipped
  ];
  const out = ecbToUsdCrosses(rows, ["EUR", "JPY", "GBP"]);
  test("USD/JPY = JPY per EUR ÷ USD per EUR", () => {
    expect(out.get("JPY")).toEqual([["2026-12-22", Number((172.84 / 1.069).toPrecision(6))]]);
  });
  test("EUR and GBP are stored as units per USD (inverted later into EUR/USD, GBP/USD)", () => {
    expect(out.get("EUR")![0][1]).toBeCloseTo(1 / 1.069, 5);
    expect(out.get("GBP")![0][1]).toBeCloseTo(0.8361 / 1.069, 5);
  });
});

describe("DGBAS (Taiwan) CPI XML", () => {
  const xml = `<DataSet>
    <Obs><Item>總指數(指數基期：民國110年=100)</Item><TIME_PERIOD>2026M10</TIME_PERIOD><FREQ>M</FREQ><TYPE>原始值</TYPE> <Item_VALUE>109.10</Item_VALUE></Obs>
    <Obs><Item>總指數(指數基期：民國110年=100)</Item><TIME_PERIOD>2026M10</TIME_PERIOD><FREQ>M</FREQ><TYPE>年增率(%)</TYPE> <Item_VALUE>2.41</Item_VALUE></Obs>
    <Obs><Item>總指數(指數基期：民國110年=100)</Item><TIME_PERIOD>2026M11</TIME_PERIOD><FREQ>M</FREQ><TYPE>年增率(%)</TYPE> <Item_VALUE>2.53</Item_VALUE></Obs>
    <Obs><Item>6.其他(指數基期：民國110年=100)</Item><TIME_PERIOD>2026M11</TIME_PERIOD><FREQ>M</FREQ><TYPE>年增率(%)</TYPE> <Item_VALUE>0.46</Item_VALUE></Obs>
    <Obs><Item>總指數(指數基期：民國110年=100)</Item><TIME_PERIOD>1981M01</TIME_PERIOD><FREQ>M</FREQ><TYPE>年增率(%)</TYPE> <Item_VALUE></Item_VALUE></Obs>
  </DataSet>`;
  test("reads only the headline index's year-on-year change, skipping blanks", () => {
    expect(parseDgbasCpiYoy(xml)).toEqual([["2026-10", 2.41], ["2026-11", 2.53]]);
  });
});

describe("BIS policy-rate download file", () => {
  const csv = [
    "FREQ,Frequency,REF_AREA,Reference area,TITLE,2026-11,2022-12-31,2026-12-17,2026-12-18,2026-12-19",
    'D,Daily,JP,Japan,"Policy rate, daily",,0.1,1.25,NaN,1.5',
    "M,Monthly,JP,Japan,Policy rate,1.25,,,,",
    "D,Daily,HR,Croatia,Policy rate,,0,,,",
  ].join("\n");
  test("keeps the daily rows from the start date, and skips blanks and countries with nothing recent", () => {
    expect([...parsePolicyFile(csv, "2023-01-01")]).toEqual([["JP", [["2026-12-17", 1.25], ["2026-12-19", 1.5]]]]);
  });
  test("fails loudly if the layout changes", () => {
    expect(() => parsePolicyFile("a,b\n1,2", "2023-01-01")).toThrow("unexpected layout");
  });
});
