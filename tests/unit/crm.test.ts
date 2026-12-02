import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupeKeys, leadsFromCsv, parseCsv, waNumber, weightedForecast, whatsappLink, winRate } from "../../src/lib/crm";

test("WhatsApp numbers: Indian defaults and international", () => {
  assert.equal(waNumber("98220 11111"), "919822011111");
  assert.equal(waNumber("+91 98220-11111"), "919822011111");
  assert.equal(waNumber("09822011111"), "919822011111");
  assert.equal(waNumber("919822011111"), "919822011111");
  assert.equal(waNumber("+44 7700 900123"), "447700900123");
  assert.equal(waNumber("0091 9822011111"), "919822011111");
  assert.equal(waNumber("020 4000 1234"), null); // Pune landline: not a mobile
  assert.equal(waNumber("12345"), null);
  assert.equal(waNumber(null), null);
  assert.equal(whatsappLink("9822011111", "Hi Meera, quick follow-up"), "https://wa.me/919822011111?text=Hi%20Meera%2C%20quick%20follow-up");
});

test("duplicate keys", () => {
  assert.deepEqual(dedupeKeys(" Meera@Example.com ", "+91 98220 11111"), ["e:meera@example.com", "p:9822011111"]);
  assert.deepEqual(dedupeKeys("", "123"), []);
});

test("CSV parsing: quotes, commas, newlines, CRLF, BOM", () => {
  const rows = parseCsv('﻿name,notes\r\n"Patil, Asha","Said ""call me""\nafter 5"\r\n\r\nRavi,ok');
  assert.deepEqual(rows, [["name", "notes"], ["Patil, Asha", 'Said "call me"\nafter 5'], ["Ravi", "ok"]]);
});

test("CSV to leads with header aliases", () => {
  const csv = "Full Name,Mobile Number,E-mail,Company,Budget,City\nAsha Patil,9822011111,asha@x.com,Patil Exports,\"₹1,50,000\",Pune\n,,,,,\nNo Contact,,,,,\n,,ravi@x.com,,,";
  const r = leadsFromCsv(csv);
  assert.equal(r.leads.length, 3);
  assert.deepEqual(r.leads[0], { name: "Asha Patil", companyName: "Patil Exports", email: "asha@x.com", phone: "9822011111", city: "Pune", source: "Import", notes: undefined, estimatedValue: 150000 });
  assert.equal(r.leads[2].name, "ravi@x.com");
  assert.deepEqual(r.columns.sort(), ["city", "companyName", "email", "estimatedValue", "name", "phone"]);
});

test("forecast and win rate", () => {
  assert.equal(weightedForecast([{ value: 100000, probability: 50 }, { value: 40000, probability: 25 }]), 60000);
  assert.equal(winRate(3, 1), 75);
  assert.equal(winRate(0, 0), null);
});
