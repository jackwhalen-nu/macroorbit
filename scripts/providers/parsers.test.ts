import { describe, expect, test } from "vitest";
import { parseBisFile } from "./bis";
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

describe("BIS download files", () => {
  const rates = [
    "FREQ,Frequency,REF_AREA,Reference area,TITLE,2026-11,2022-12-31,2026-12-17,2026-12-18,2026-12-19",
    'D,Daily,JP,Japan,"Policy rate, daily",,0.1,1.25,NaN,1.5',
    "M,Monthly,JP,Japan,Policy rate,1.25,,,,",
    "D,Daily,HR,Croatia,Policy rate,,0,,,",
    "D,Daily,US,United States,Policy rate,,4,4,4,4",
  ].join("\n");
  const q = { freq: "D", areas: ["JP", "HR"], keyCol: "REF_AREA", start: "2023-01-01" } as const;

  test("policy rates: daily rows from the start date, skipping blanks and countries not asked for", () => {
    expect([...parseBisFile(rates, { ...q, areas: [...q.areas] })]).toEqual([["JP", [["2026-12-17", 1.25], ["2026-12-19", 1.5]]]]);
  });

  test("inflation: the monthly year-on-year rows, not the index or the annual ones", () => {
    const cpi = [
      "FREQ,Frequency,REF_AREA,Reference area,UNIT_MEASURE,Unit of measure,2025,2025-12,2026-10,2026-11",
      'M,Monthly,CL,Chile,628,"Index, 2010 = 100",,190,195.4,196.5',
      'A,Annual,CL,Chile,771,"Year-on-year changes, in per cent",4.2,,,',
      'M,Monthly,CL,Chile,771,"Year-on-year changes, in per cent",,3.9,4.52,4.84',
    ].join("\r\n");
    const out = parseBisFile(cpi, { freq: "M", areas: ["CL"], where: { UNIT_MEASURE: "771" }, keyCol: "REF_AREA", start: "2026-01" });
    expect([...out]).toEqual([["CL", [["2026-10", 4.52], ["2026-11", 4.84]]]]);
  });

  test("exchange rates: daily averages, named by currency", () => {
    const fx = [
      "FREQ,REF_AREA,CURRENCY,COLLECTION,2026-11,2026-12-18,2026-12-21",
      "D,CL,CLP,A,,1012.7,1013.92",
      "D,CL,CLP,E,,1,1",
      "M,CL,CLP,A,999.2,,",
    ].join("\n");
    const out = parseBisFile(fx, { freq: "D", areas: ["CL"], where: { COLLECTION: "A" }, keyCol: "CURRENCY", start: "2025-12-01" });
    expect([...out]).toEqual([["CLP", [["2026-12-18", 1012.7], ["2026-12-21", 1013.92]]]]);
  });

  test("fails loudly if the layout changes", () => {
    expect(() => parseBisFile("a,b\n1,2", { ...q, areas: [...q.areas] })).toThrow("unexpected layout");
    expect(() => parseBisFile("FREQ,REF_AREA,2026-12-18\nD,JP", { ...q, areas: [...q.areas] })).toThrow("uneven rows");
  });
});
