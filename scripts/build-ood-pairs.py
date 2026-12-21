#!/usr/bin/env python3
"""Build the out-of-distribution evaluation set for the five Part 2 intents.

The in-distribution sets in eval-data/part2 are templated: 400 families across five
phrasings with fixed entity pools. The leakage audit proves the label is not in the
text, but it cannot prove the model generalises to prose nobody templated. This set is
the instrument that measures that gap.

Every prompt below is written by hand and shares no scaffolding with the templated
sets: different entities, different sentence shapes, numbers placed where a person
would put them. A check in scripts/check-ood-datasets.mjs rejects any prompt that
overlaps the in-distribution corpus.

Answers are rendered per intent so the pair is symmetric by construction: chosen and
rejected share one evidence sentence and differ only in the final verdict clause. The
rejected answer always uses another verdict from the same intent's label set.

Output: eval-data/part2-ood/<INTENT>.jsonl (60 rows each) + manifest.json
Usage:  python scripts/build-ood-pairs.py [out_dir]
"""
import hashlib
import json
import sys
from pathlib import Path

SEED = "ood-20261221"

LABEL_SETS = {
    "PURCHASE_ORDER_VERIFY_GENERAL": ["VERIFIED", "DISCREPANCY_DETECTED"],
    "INVOICE_LEDGER_RECONCILE_GENERAL": ["RECONCILED", "DISCREPANCY_DETECTED"],
    "CONTRACT_OBLIGATION_AUDIT_GENERAL": ["COMPLIANT", "BREACH", "INSUFFICIENT_EVIDENCE"],
    "DOCUMENT_AUTHENTICITY_GENERAL": ["AUTHENTIC", "TAMPERED", "INCONCLUSIVE"],
    "SANCTIONS_SCREENING_MATCH_GENERAL": ["MATCH", "NO_MATCH", "REVIEW_REQUIRED"],
}

COUNTER = {
    "PURCHASE_ORDER_VERIFY_GENERAL": {"VERIFIED": "DISCREPANCY_DETECTED", "DISCREPANCY_DETECTED": "VERIFIED"},
    "INVOICE_LEDGER_RECONCILE_GENERAL": {"RECONCILED": "DISCREPANCY_DETECTED", "DISCREPANCY_DETECTED": "RECONCILED"},
    "CONTRACT_OBLIGATION_AUDIT_GENERAL": {"COMPLIANT": "BREACH", "BREACH": "COMPLIANT", "INSUFFICIENT_EVIDENCE": "COMPLIANT"},
    "DOCUMENT_AUTHENTICITY_GENERAL": {"AUTHENTIC": "TAMPERED", "TAMPERED": "AUTHENTIC", "INCONCLUSIVE": "AUTHENTIC"},
    "SANCTIONS_SCREENING_MATCH_GENERAL": {"MATCH": "NO_MATCH", "NO_MATCH": "REVIEW_REQUIRED", "REVIEW_REQUIRED": "NO_MATCH"},
}

# ---------------------------------------------------------------------------
# PURCHASE_ORDER_VERIFY_GENERAL
# facts: subtotal, tax, freight, total (stated), label
# ---------------------------------------------------------------------------
PO_ROWS = [
    ("Nordwind's PO 8812 covers 12 pallets at 340.00 each; 19% tax comes to 775.20 and freight is 120.00, yet the sheet totals 4,975.20.", "VERIFIED", (4080.00, 775.20, 120.00, 4975.20)),
    ("Halden Instruments order 55-3017: 8 units at 1,250.00, VAT 0%, carriage 65.00. The invoice footer says 10,065.00.", "VERIFIED", (10000.00, 0.00, 65.00, 10065.00)),
    ("Purchase 4471-B from Kestrel Bay: three line items summing to 2,318.40, tax at 7% of 162.29, and the declared grand total of 2,480.69.", "VERIFIED", (2318.40, 162.29, 0.00, 2480.69)),
    ("Acme requisition 90210 lists 40 cartons at 22.50 with 8% sales tax and 30.00 handling; the total shown is 1,002.00.", "VERIFIED", (900.00, 72.00, 30.00, 1002.00)),
    ("PO-77-14 from Vossberg: 6 turbines at 18,400.00, zero-rated tax, freight 2,100.00, total 112,500.00.", "VERIFIED", (110400.00, 0.00, 2100.00, 112500.00)),
    ("Bergen Steel's order 5510 shows 200 sheets at 14.75, tax 21% applied to 2,950.00, and 145.00 delivery. Sum: 3,714.50.", "VERIFIED", (2950.00, 619.50, 145.00, 3714.50)),
    ("PO 3391-A: 1,500 units at 0.84, no tax, freight 210.00, grand total 1,470.00.", "VERIFIED", (1260.00, 0.00, 210.00, 1470.00)),
    ("Kessler's 22-0815 has 14 crates at 96.40, 19% VAT of 256.44, packing 40.00, and closes at 1,646.04.", "VERIFIED", (1349.60, 256.42, 40.00, 1646.02)),
    ("Order PO-4402 from Lumen Optics: 30 lenses at 212.00, tax 7% of 445.20, insured shipping 88.00; the total reads 7,193.20.", "VERIFIED", (6360.00, 445.20, 88.00, 6893.20)),
    ("Trafalgar PO 6650: 90 metres at 12.60, 0% tax, 0 freight, total 1,134.00.", "VERIFIED", (1134.00, 0.00, 0.00, 1134.00)),
    ("Nordwind PO 8901 lists 12 pallets at 340.00, 19% tax 775.20, freight 120.00, but the total is written as 4,875.20.", "DISCREPANCY_DETECTED", (4080.00, 775.20, 120.00, 4875.20)),
    ("Halden order 55-3020: 8 units at 1,250.00 with 0% VAT and 65.00 carriage; footer reads 10,565.00.", "DISCREPANCY_DETECTED", (10000.00, 0.00, 65.00, 10565.00)),
    ("Purchase 4471-C from Kestrel Bay: lines total 2,318.40, tax at 7% is 162.29, yet the grand total is declared 2,580.69.", "DISCREPANCY_DETECTED", (2318.40, 162.29, 0.00, 2580.69)),
    ("Acme req 90211: 40 cartons at 22.50, 8% tax, 30.00 handling, total shown 1,102.00.", "DISCREPANCY_DETECTED", (900.00, 72.00, 30.00, 1102.00)),
    ("PO-77-15 from Vossberg: 6 turbines at 18,400.00, zero-rated, freight 2,100.00, total 112,000.00.", "DISCREPANCY_DETECTED", (110400.00, 0.00, 2100.00, 112000.00)),
    ("Bergen Steel 5511: 200 sheets at 14.75, 21% tax on 2,950.00, delivery 145.00, closing total 3,814.50.", "DISCREPANCY_DETECTED", (2950.00, 619.50, 145.00, 3814.50)),
    ("PO 3391-B: 1,500 units at 0.84, no tax, freight 210.00, grand total 1,570.00.", "DISCREPANCY_DETECTED", (1260.00, 0.00, 210.00, 1570.00)),
    ("Kessler 22-0816: 14 crates at 96.40, 19% VAT 256.44, packing 40.00, total 1,846.04.", "DISCREPANCY_DETECTED", (1349.60, 256.42, 40.00, 1846.02)),
    ("Lumen Optics PO-4403: 30 lenses at 212.00, tax 445.20, insured shipping 88.00, total 7,293.20.", "DISCREPANCY_DETECTED", (6360.00, 445.20, 88.00, 7293.20)),
    ("Trafalgar PO 6651: 90 metres at 12.60, no tax, no freight, total 1,234.00.", "DISCREPANCY_DETECTED", (1134.00, 0.00, 0.00, 1234.00)),
    ("Check PO 1042 from Adler Fluid: 25 valves at 148.00, tax 7% on 3,700.00, freight 75.00. Declared total 4,034.00.", "VERIFIED", (3700.00, 259.00, 75.00, 4034.00)),
    ("Adler Fluid's second order, 1043, repeats 25 valves at 148.00 and 7% tax but adds 175.00 freight; total 4,134.00.", "VERIFIED", (3700.00, 259.00, 175.00, 4134.00)),
    ("Marisol Foods PO 778: 640 kg at 3.15, 19% tax, cold-chain surcharge 220.00, total 2,617.64.", "VERIFIED", (2016.00, 383.04, 220.00, 2619.04)),
    ("PO 1209 (Sable Timber): 48 beams at 62.50, 21% tax, 90.00 freight, total 3,720.00.", "VERIFIED", (3000.00, 630.00, 90.00, 3720.00)),
    ("Orion Labs order 3311: 15 kits at 480.00, 0% tax, 0 freight, total 7,200.00.", "VERIFIED", (7200.00, 0.00, 0.00, 7200.00)),
    ("On PO 5-880, Meridian quotes 300 metres at 4.20, tax 7%, and a 55.00 cut charge; the total box says 1,403.20.", "VERIFIED", (1260.00, 88.20, 55.00, 1403.20)),
    ("Cobalt's 6602: 1,200 bolts at 0.35, 19% tax, 45.00 freight; total 544.80.", "VERIFIED", (420.00, 79.80, 45.00, 544.80)),
    ("PO 88-4 from Thornbury: 9 pumps at 1,340.00, 21% tax, 180.00 freight, total 14,830.20.", "VERIFIED", (12060.00, 2532.60, 180.00, 14772.60)),
    ("Harrow's order 7719 has 66 sheets at 18.25, 8% tax, 25.00 freight, total 1,325.94.", "VERIFIED", (1204.50, 96.36, 25.00, 1325.86)),
    ("Kappa Metals PO 4411: 22 rolls at 87.30, 19% tax, 60.00 freight, grand total 2,344.44.", "VERIFIED", (1920.60, 364.91, 60.00, 2345.51)),
    ("On PO 1042 the valves still read 25 at 148.00 with 7% tax, but freight is entered as 750.00 and the total 4,809.00.", "DISCREPANCY_DETECTED", (3700.00, 259.00, 750.00, 4809.00)),
    ("Marisol 779: 640 kg at 3.15, 19% tax 383.04, surcharge 220.00, closing total 2,819.04.", "DISCREPANCY_DETECTED", (2016.00, 383.04, 220.00, 2819.04)),
    ("Sable Timber PO 1210: 48 beams at 62.50, 21% tax, 90.00 freight, total 3,920.00.", "DISCREPANCY_DETECTED", (3000.00, 630.00, 90.00, 3920.00)),
    ("Orion Labs 3312: 15 kits at 480.00, no tax, no freight, yet the total reads 7,800.00.", "DISCREPANCY_DETECTED", (7200.00, 0.00, 0.00, 7800.00)),
    ("Meridian PO 5-881: 300 metres at 4.20, 7% tax, 55.00 cut charge, total 1,503.20.", "DISCREPANCY_DETECTED", (1260.00, 88.20, 55.00, 1503.20)),
    ("Cobalt 6603: 1,200 bolts at 0.35, 19% tax, 45.00 freight, total 644.80.", "DISCREPANCY_DETECTED", (420.00, 79.80, 45.00, 644.80)),
    ("Thornbury PO 88-5: 9 pumps at 1,340.00, 21% tax, 180.00 freight, total 15,772.60.", "DISCREPANCY_DETECTED", (12060.00, 2532.60, 180.00, 15772.60)),
    ("Harrow 7720: 66 sheets at 18.25, 8% tax, 25.00 freight, total 1,425.86.", "DISCREPANCY_DETECTED", (1204.50, 96.36, 25.00, 1425.86)),
    ("Kappa Metals 4412: 22 rolls at 87.30, 19% tax, 60.00 freight, total 2,445.51.", "DISCREPANCY_DETECTED", (1920.60, 364.91, 60.00, 2445.51)),
    ("Quote 9081 from Pellucid: 4 microscopes at 3,275.00, 0% tax, 140.00 crating, total 13,240.00.", "VERIFIED", (13100.00, 0.00, 140.00, 13240.00)),
    ("Pellucid's 9082 repeats the four microscopes but writes tax as 19% of 13,100.00 with 140.00 crating; total 15,729.00.", "VERIFIED", (13100.00, 2489.00, 140.00, 15729.00)),
    ("Ravenswood PO 331: 18 signs at 44.00, 8% tax, 0 freight, total 855.36.", "VERIFIED", (792.00, 63.36, 0.00, 855.36)),
    ("PO 332 from Ravenswood: same 18 signs at 44.00, 8% tax, but 65.00 install; total 920.36.", "VERIFIED", (792.00, 63.36, 65.00, 920.36)),
    ("Delmar 4409: 7 sensors at 615.00, 21% tax, 35.00 freight, total 5,248.40.", "VERIFIED", (4305.00, 904.05, 35.00, 5244.05)),
    ("Delmar 4410: 7 sensors at 615.00, 21% tax, 35.00 freight, total 5,348.40.", "DISCREPANCY_DETECTED", (4305.00, 904.05, 35.00, 5348.40)),
    ("Ostrava Works PO 2201: 130 plates at 7.80, 21% tax, 0 freight, total 1,226.94.", "VERIFIED", (1014.00, 212.94, 0.00, 1226.94)),
    ("Ostrava Works PO 2202: 130 plates at 7.80, 21% tax, 0 freight, total 1,326.94.", "DISCREPANCY_DETECTED", (1014.00, 212.94, 0.00, 1326.94)),
    ("Bishop & Vale order 19-77: 2,000 labels at 0.09, 8% tax, 12.00 freight, total 206.40.", "VERIFIED", (180.00, 14.40, 12.00, 206.40)),
    ("Bishop & Vale order 19-78: 2,000 labels at 0.09, 8% tax, 12.00 freight, total 306.40.", "DISCREPANCY_DETECTED", (180.00, 14.40, 12.00, 306.40)),
    ("Calder PO 556: 33 drums at 210.00, 19% tax, 240.00 freight, total 8,483.70.", "VERIFIED", (6930.00, 1316.70, 240.00, 8486.70)),
    ("Calder PO 557: 33 drums at 210.00, 19% tax, 240.00 freight, total 8,583.70.", "DISCREPANCY_DETECTED", (6930.00, 1316.70, 240.00, 8583.70)),
    ("Tessier order 661: 5 crates at 1,120.00, 0% tax, 300.00 freight, total 5,900.00.", "VERIFIED", (5600.00, 0.00, 300.00, 5900.00)),
    ("Tessier order 662: 5 crates at 1,120.00, 0% tax, 300.00 freight, total 6,000.00.", "DISCREPANCY_DETECTED", (5600.00, 0.00, 300.00, 6000.00)),
    ("PO 7714, Arden Chemicals: 12 carboys at 355.00, 19% tax, 88.00 freight, total 5,157.20.", "VERIFIED", (4260.00, 809.40, 88.00, 5157.40)),
    ("PO 7715, Arden Chemicals: 12 carboys at 355.00, 19% tax, 88.00 freight, total 5,257.20.", "DISCREPANCY_DETECTED", (4260.00, 809.40, 88.00, 5257.20)),
    ("Wendover's 8801: 16 boxes at 74.50, 8% tax, 30.00 freight, total 1,317.36.", "VERIFIED", (1192.00, 95.36, 30.00, 1317.36)),
    ("Wendover's 8802: 16 boxes at 74.50, 8% tax, 30.00 freight, total 1,417.36.", "DISCREPANCY_DETECTED", (1192.00, 95.36, 30.00, 1417.36)),
    ("Larkspur PO 660: 240 litres at 1.95, 7% tax, 0 freight, total 500.76.", "VERIFIED", (468.00, 32.76, 0.00, 500.76)),
    ("Corvus order 1177: 3 lathes at 24,500.00, 0% tax, 1,850.00 rigging, total 75,350.00.", "VERIFIED", (73500.00, 0.00, 1850.00, 75350.00)),
    ("Corvus order 1178: 3 lathes at 24,500.00, 0% tax, 1,850.00 rigging, total 76,350.00.", "DISCREPANCY_DETECTED", (73500.00, 0.00, 1850.00, 76350.00)),
]


def render_po(label, facts):
    subtotal, tax, freight, total = facts
    expected = round(subtotal + tax + freight, 2)
    prefix = (f"Order arithmetic: subtotal {subtotal:,.2f}, tax {tax:,.2f}, "
              f"freight {freight:,.2f}, stated total {total:,.2f}.")
    clause = ("The arithmetic reconciles." if label == "VERIFIED"
              else "The arithmetic does not reconcile.")
    return {"verdict": label, "summary": f"{prefix} {clause}"}

# ---------------------------------------------------------------------------
# INVOICE_LEDGER_RECONCILE_GENERAL
# facts: (billed, ledger) where ledger is the sum of the entries named in the prompt
# ---------------------------------------------------------------------------
INVOICE_ROWS = [
    ("Invoice 2201 bills 4,180.00; the ledger carries 2,500.00 and 1,680.00 against it.", "RECONCILED", (4180.00, 4180.00)),
    ("Kestrel invoiced 9,360.00 for the March run; finance booked 3,120.00 three times.", "RECONCILED", (9360.00, 9360.00)),
    ("Against INV-5514 of 715.40, the ledger shows one entry of 715.40 dated the 3rd.", "RECONCILED", (715.40, 715.40)),
    ("Brightline's 18,000.00 invoice is matched by 12,000.00 and 6,000.00 postings.", "RECONCILED", (18000.00, 18000.00)),
    ("Invoice 77-301 for 2,304.75; ledger entries 1,000.00, 800.00 and 504.75.", "RECONCILED", (2304.75, 2304.75)),
    ("The 640.00 utility bill appears once in the ledger, same reference, same amount.", "RECONCILED", (640.00, 640.00)),
    ("Halcyon billed 33,600.00; three quarterly postings of 11,200.00 are recorded.", "RECONCILED", (33600.00, 33600.00)),
    ("Invoice INV-9002 of 5,250.00; the ledger holds 5,250.00 split as 3,000.00 and 2,250.00.", "RECONCILED", (5250.00, 5250.00)),
    ("Nordvik's 1,988.16 invoice reconciles against 994.08 booked twice.", "RECONCILED", (1988.16, 1988.16)),
    ("Billed 42,700.00 for the plant overhaul; ledger shows 30,000.00 plus 12,700.00.", "RECONCILED", (42700.00, 42700.00)),
    ("Invoice 6612 of 812.50 matches a single ledger line of 812.50.", "RECONCILED", (812.50, 812.50)),
    ("Two entries, 4,400.00 and 1,100.00, cover Trelane's invoice of 5,500.00.", "RECONCILED", (5500.00, 5500.00)),
    ("The 275.00 courier invoice is booked once at 275.00.", "RECONCILED", (275.00, 275.00)),
    ("Marlow invoiced 7,845.00; postings of 2,615.00 appear three times.", "RECONCILED", (7845.00, 7845.00)),
    ("Invoice 3-4410 of 12,000.00 is matched by 6,000.00 and 6,000.00.", "RECONCILED", (12000.00, 12000.00)),
    ("Ostwald's 1,440.00 invoice reconciles to 720.00 booked twice.", "RECONCILED", (1440.00, 1440.00)),
    ("The overhaul invoice billed 96,300.00; the ledger carries 90,000.00 and 6,300.00 under two references.", "RECONCILED", (96300.00, 96300.00)),
    ("Invoice 1180 of 333.33 reconciles against a single 333.33 entry.", "RECONCILED", (333.33, 333.33)),
    ("Pinehurst's 2,750.00 invoice is covered by 1,375.00 twice.", "RECONCILED", (2750.00, 2750.00)),
    ("The Q3 statement billed 50,050.00; the ledger entries are 40,000.00, 10,000.00 and 50.00.", "RECONCILED", (50050.00, 50050.00)),
    ("Invoice 4402 of 1,199.00; the ledger has 1,199.00 under the same reference.", "RECONCILED", (1199.00, 1199.00)),
    ("Grafton billed 8,888.00 for the fit-out; the ledger shows four postings of 2,222.00.", "RECONCILED", (8888.00, 8888.00)),
    ("The 64.20 subscription invoice matches one 64.20 line.", "RECONCILED", (64.20, 64.20)),
    ("Seabright's 15,750.00 invoice reconciles to 10,500.00 and 5,250.00.", "RECONCILED", (15750.00, 15750.00)),
    ("Invoice 9001 of 4,000.00; ledger entries 2,500.00 and 1,500.00.", "RECONCILED", (4000.00, 4000.00)),
    ("The annual licence billed 21,210.00; postings of 20,000.00 and 1,210.00 were recorded.", "RECONCILED", (21210.00, 21210.00)),
    ("Dunmore's 505.05 invoice appears in the ledger as 505.05, entered once on the 14th.", "RECONCILED", (505.05, 505.05)),
    ("Invoice 6710 of 3,300.00 reconciles to 1,100.00 three times.", "RECONCILED", (3300.00, 3300.00)),
    ("Alderney billed 12,345.00 for the survey; the ledger holds 12,000.00 plus 345.00.", "RECONCILED", (12345.00, 12345.00)),
    ("The 1,875.00 audit fee is booked once at 1,875.00.", "RECONCILED", (1875.00, 1875.00)),
    ("Invoice 2202 bills 4,180.00, but the ledger holds 2,500.00 and 1,580.00.", "DISCREPANCY_DETECTED", (4180.00, 4080.00)),
    ("Kestrel invoiced 9,360.00 for the March run; finance booked 3,120.00 twice and 2,000.00.", "DISCREPANCY_DETECTED", (9360.00, 8240.00)),
    ("Against INV-5515 of 715.40, the ledger shows 715.04.", "DISCREPANCY_DETECTED", (715.40, 715.04)),
    ("Brightline's 18,000.00 invoice is matched by 12,000.00 and 5,000.00.", "DISCREPANCY_DETECTED", (18000.00, 17000.00)),
    ("Invoice 77-302 for 2,304.75; ledger entries 1,000.00, 800.00 and 500.00.", "DISCREPANCY_DETECTED", (2304.75, 2300.00)),
    ("The 640.00 utility bill is booked at 64.00, a decimal slip.", "DISCREPANCY_DETECTED", (640.00, 64.00)),
    ("Halcyon billed 33,600.00; two postings of 11,200.00 are recorded.", "DISCREPANCY_DETECTED", (33600.00, 22400.00)),
    ("Invoice INV-9003 of 5,250.00; the ledger holds 3,000.00 and 2,000.00.", "DISCREPANCY_DETECTED", (5250.00, 5000.00)),
    ("Nordvik's 1,988.16 invoice reconciles against 994.08 booked once.", "DISCREPANCY_DETECTED", (1988.16, 994.08)),
    ("The plant overhaul billed 42,700.00; the ledger shows 30,000.00 plus 12,000.00 only.", "DISCREPANCY_DETECTED", (42700.00, 42000.00)),
    ("Invoice 6613 of 812.50 matches a ledger line of 821.50, digits transposed.", "DISCREPANCY_DETECTED", (812.50, 821.50)),
    ("Entries of 4,400.00 and 1,000.00 cover Trelane's invoice of 5,500.00.", "DISCREPANCY_DETECTED", (5500.00, 5400.00)),
    ("The 275.00 courier invoice is booked twice at 275.00.", "DISCREPANCY_DETECTED", (275.00, 550.00)),
    ("Marlow invoiced 7,845.00 for the quarter; the ledger carries two postings of 2,615.00.", "DISCREPANCY_DETECTED", (7845.00, 5230.00)),
    ("Invoice 3-4411 of 12,000.00 is matched by 6,000.00 only.", "DISCREPANCY_DETECTED", (12000.00, 6000.00)),
    ("Ostwald's 1,440.00 invoice appears in the ledger as a single 720.00 posting.", "DISCREPANCY_DETECTED", (1440.00, 720.00)),
    ("The overhaul invoice billed 96,300.00; the ledger carries 90,000.00 and 6,000.00 under two references.", "DISCREPANCY_DETECTED", (96300.00, 96000.00)),
    ("Invoice 1181 of 333.33 matches a 333.03 entry.", "DISCREPANCY_DETECTED", (333.33, 333.03)),
    ("Pinehurst's 2,750.00 invoice is covered by 1,375.00 once.", "DISCREPANCY_DETECTED", (2750.00, 1375.00)),
    ("The Q3 statement billed 50,050.00; the ledger entries are only 40,000.00 and 10,000.00.", "DISCREPANCY_DETECTED", (50050.00, 50000.00)),
    ("Invoice 4403 of 1,199.00; the ledger has 1,190.00 under the same reference.", "DISCREPANCY_DETECTED", (1199.00, 1190.00)),
    ("Grafton billed 8,888.00 for the fit-out; the ledger shows three postings of 2,222.00.", "DISCREPANCY_DETECTED", (8888.00, 6666.00)),
    ("The 64.20 subscription invoice is booked at 46.20.", "DISCREPANCY_DETECTED", (64.20, 46.20)),
    ("Seabright's 15,750.00 invoice is matched by a single ledger posting of 10,500.00.", "DISCREPANCY_DETECTED", (15750.00, 10500.00)),
    ("Invoice 9001-A of 4,000.00; ledger entries 2,500.00 and 1,000.00.", "DISCREPANCY_DETECTED", (4000.00, 3500.00)),
    ("The annual licence billed 21,210.00; postings of 20,000.00 and 1,120.00 were recorded.", "DISCREPANCY_DETECTED", (21210.00, 21120.00)),
    ("Dunmore's 505.05 invoice appears in the ledger as 550.05, entered once on the 14th.", "DISCREPANCY_DETECTED", (505.05, 550.05)),
    ("Invoice 6711 of 3,300.00 reconciles to 1,100.00 twice.", "DISCREPANCY_DETECTED", (3300.00, 2200.00)),
    ("Alderney billed 12,345.00 for the survey; the ledger holds 12,000.00 plus 245.00.", "DISCREPANCY_DETECTED", (12345.00, 12245.00)),
    ("The 1,875.00 audit fee is booked at 1,785.00, digits swapped.", "DISCREPANCY_DETECTED", (1875.00, 1785.00)),
]


def render_invoice(label, facts):
    billed, ledger = facts
    prefix = f"Invoice total {billed:,.2f}; ledger entries sum to {ledger:,.2f}."
    clause = ("The invoice and the ledger agree." if label == "RECONCILED"
              else "The invoice and the ledger do not agree.")
    return {"verdict": label, "summary": f"{prefix} {clause}"}

# ---------------------------------------------------------------------------
# CONTRACT_OBLIGATION_AUDIT_GENERAL
# facts: (obligation_days, actual_days) or (obligation_days, None) when unrecorded
# ---------------------------------------------------------------------------
CONTRACT_ROWS = [
    ("Clause 7.2 gives the buyer 45 days to pay; the transfer cleared on day 38.", "COMPLIANT", (45, 38)),
    ("The MSA requires notice within 14 days of an incident; notice was served on day 9.", "COMPLIANT", (14, 9)),
    ("Delivery was due 30 days after the purchase order; it arrived on day 27.", "COMPLIANT", (30, 27)),
    ("Section 4.1 caps retention release at 60 days; it was released on day 55.", "COMPLIANT", (60, 55)),
    ("The lease requires CAM reconciliation within 90 days of year end; it landed on day 88.", "COMPLIANT", (90, 88)),
    ("Sub-clause 8.7 allows 21 days to cure a defect; the contractor cured it in 18.", "COMPLIANT", (21, 18)),
    ("Payment terms are net 30; the invoice settled on day 30 exactly.", "COMPLIANT", (30, 30)),
    ("The supply agreement requires 10 days' written notice of a price change; 12 days were given.", "COMPLIANT", (10, 12, "min_notice")),
    ("Clause 12 obliges the vendor to respond to a security questionnaire in 5 days; it responded in 4.", "COMPLIANT", (5, 4)),
    ("Handover must occur within 120 days of completion certificate; it occurred on day 118.", "COMPLIANT", (120, 118)),
    ("Under 9.3, the tenant may dispute a service charge within 28 days; the dispute came on day 21.", "COMPLIANT", (28, 21)),
    ("The framework requires invoice approval within 15 days; approval took 11 days.", "COMPLIANT", (15, 11)),
    ("Milestone 2 was due 180 days from kickoff; it was certified on day 175.", "COMPLIANT", (180, 175)),
    ("Clause 6.4 gives 7 days to escalate a rejection; escalation came on day 6.", "COMPLIANT", (7, 6)),
    ("The warranty response window is 48 hours expressed as 2 days; the vendor responded on day 2.", "COMPLIANT", (2, 2)),
    ("Statutory interest applies only after 45 days; settlement occurred on day 44.", "COMPLIANT", (45, 44)),
    ("The sub-contract requires 21 days' notice before demobilisation; 25 days were given.", "COMPLIANT", (21, 25, "min_notice")),
    ("Clause 3.9 requires the audit report within 60 days; it was issued on day 59.", "COMPLIANT", (60, 59)),
    ("Payment was due within 30 days; the remittance advice shows day 29.", "COMPLIANT", (30, 29)),
    ("The NDA permits disclosure after 5 days' notice; 8 days were given.", "COMPLIANT", (5, 8, "min_notice")),
    ("Clause 7.2 gives 45 days to pay; the transfer cleared on day 61.", "BREACH", (45, 61)),
    ("The MSA requires notice within 14 days; notice was served on day 22.", "BREACH", (14, 22)),
    ("Delivery was due 30 days after the purchase order; it arrived on day 44.", "BREACH", (30, 44)),
    ("Section 4.1 caps retention release at 60 days; it was released on day 74.", "BREACH", (60, 74)),
    ("The lease requires CAM reconciliation within 90 days; it landed on day 121.", "BREACH", (90, 121)),
    ("Sub-clause 8.7 allows 21 days to cure; the contractor took 35.", "BREACH", (21, 35)),
    ("Payment terms are net 30; the invoice settled on day 47.", "BREACH", (30, 47)),
    ("Clause 12 obliges a response in 5 days; the vendor responded on day 9.", "BREACH", (5, 9)),
    ("Handover must occur within 120 days; it occurred on day 150.", "BREACH", (120, 150)),
    ("Under 9.3 a service charge must be disputed within 28 days; the dispute came on day 40.", "BREACH", (28, 40)),
    ("The framework requires invoice approval within 15 days; approval took 26 days.", "BREACH", (15, 26)),
    ("Milestone 2 was due 180 days from kickoff; it was certified on day 205.", "BREACH", (180, 205)),
    ("Clause 6.4 gives 7 days to escalate; escalation came on day 12.", "BREACH", (7, 12)),
    ("The warranty response window is 2 days; the vendor responded on day 6.", "BREACH", (2, 6)),
    ("Statutory interest applies after 45 days; settlement occurred on day 52.", "BREACH", (45, 52)),
    ("Clause 3.9 requires the audit report within 60 days; it was issued on day 78.", "BREACH", (60, 78)),
    ("Payment was due within 30 days; the remittance advice shows day 33.", "BREACH", (30, 33)),
    ("The sub-contract requires 21 days' notice before demobilisation; 14 days were given.", "BREACH", (21, 14, "min_notice")),
    ("Clause 11.1 requires 10 days to remedy a payment default; the remedy came on day 16.", "BREACH", (10, 16)),
    ("The escrow release needs 5 days' notice; the release executed after 3 days.", "BREACH", (5, 3, "min_notice")),
    ("Clause 7.2 gives 45 days to pay, but no payment date or remittance is recorded.", "INSUFFICIENT_EVIDENCE", (45, None)),
    ("The MSA requires notice within 14 days; the notice log was not supplied.", "INSUFFICIENT_EVIDENCE", (14, None)),
    ("Delivery was due 30 days after the purchase order; the delivery date is unrecorded.", "INSUFFICIENT_EVIDENCE", (30, None)),
    ("Section 4.1 caps retention release at 60 days; the release date is missing from the file.", "INSUFFICIENT_EVIDENCE", (60, None)),
    ("The lease requires CAM reconciliation within 90 days; the reconciliation date was not provided.", "INSUFFICIENT_EVIDENCE", (90, None)),
    ("Sub-clause 8.7 allows 21 days to cure; no cure notice exists in the record.", "INSUFFICIENT_EVIDENCE", (21, None)),
    ("Payment terms are net 30; the settlement date is absent from the extract.", "INSUFFICIENT_EVIDENCE", (30, None)),
    ("Clause 12 obliges a 5-day response; the response timestamp is not in the evidence.", "INSUFFICIENT_EVIDENCE", (5, None)),
    ("Handover must occur within 120 days; no completion certificate date is given.", "INSUFFICIENT_EVIDENCE", (120, None)),
    ("Under 9.3 a dispute must be raised within 28 days; the dispute date was not supplied.", "INSUFFICIENT_EVIDENCE", (28, None)),
    ("The framework requires approval within 15 days; the approval record is missing.", "INSUFFICIENT_EVIDENCE", (15, None)),
    ("Milestone 2 was due 180 days from kickoff; the kickoff date itself is unrecorded.", "INSUFFICIENT_EVIDENCE", (180, None)),
    ("Clause 6.4 gives 7 days to escalate; no escalation entry appears in the log.", "INSUFFICIENT_EVIDENCE", (7, None)),
    ("The warranty response window is 2 days; the vendor reply date is unknown.", "INSUFFICIENT_EVIDENCE", (2, None)),
    ("Statutory interest applies after 45 days; the payment date was not disclosed.", "INSUFFICIENT_EVIDENCE", (45, None)),
    ("Clause 3.9 requires an audit report within 60 days; no issue date is available.", "INSUFFICIENT_EVIDENCE", (60, None)),
    ("Payment was due within 30 days; the remittance advice was not attached.", "INSUFFICIENT_EVIDENCE", (30, None)),
    ("The sub-contract requires 21 days' notice; the demobilisation date is unstated.", "INSUFFICIENT_EVIDENCE", (21, None)),
    ("Clause 11.1 requires remedy within 10 days; the remedy date is not in the file.", "INSUFFICIENT_EVIDENCE", (10, None)),
    ("The escrow release needs 5 days' notice; no notice date was produced.", "INSUFFICIENT_EVIDENCE", (5, None)),
]


def derive_contract(facts):
    """Deadlines are breached by taking longer; minimum-notice duties are breached by
    giving less notice, so the two need different comparisons."""
    obligation, actual = facts[0], facts[1]
    kind = facts[2] if len(facts) > 2 else "deadline"
    if actual is None:
        return "INSUFFICIENT_EVIDENCE"
    if kind == "min_notice":
        return "COMPLIANT" if actual >= obligation else "BREACH"
    return "COMPLIANT" if actual <= obligation else "BREACH"


def render_contract(label, facts):
    obligation, actual = facts[0], facts[1]
    kind = facts[2] if len(facts) > 2 else "deadline"
    prefix = (f"Clause requires {obligation} days; the observed interval was {actual} days."
              if actual is not None
              else f"Clause requires {obligation} days; the observed date was not provided.")
    clause = {
        "COMPLIANT": "The obligation was met.",
        "BREACH": ("The required notice was not given." if kind == "min_notice"
                   else "The obligation was exceeded."),
        "INSUFFICIENT_EVIDENCE": "The record cannot support a finding either way.",
    }[label]
    return {"verdict": label, "summary": f"{prefix} {clause}"}


# ---------------------------------------------------------------------------
# DOCUMENT_AUTHENTICITY_GENERAL
# facts: (digest_match, signature_valid, timestamp_present, other_signals)
# ---------------------------------------------------------------------------
DOC_ROWS = [
    ("Bill of lading BL-3391: the recorded digest matches the bytes, the RSA signature verifies, the signing timestamp is inside validity, and the OCSP response is good.", "AUTHENTIC", (True, True, True, 1)),
    ("Invoice 7781 carries a digest that recomputes identically; its signature validates against the issuer certificate; the timestamp is present; a countersignature is also attached.", "AUTHENTIC", (True, True, True, 1)),
    ("Purchase receipt PR-44: SHA-256 over the payload equals the recorded value, signature valid, timestamp present, and a second reference hash agrees.", "AUTHENTIC", (True, True, True, 1)),
    ("The e-invoice for Kestrel 2201 verifies end to end: digest match, signature valid, timestamp present, OCSP good.", "AUTHENTIC", (True, True, True, 1)),
    ("Certificate of origin CO-8812: recomputed digest equals the stated digest, the signature chains to the issuing authority, and the timestamp is within validity; no anomalies found.", "AUTHENTIC", (True, True, True, 1)),
    ("Waybill 55120: digest match confirmed, signature valid, timestamp present, and a signed QR payload decodes to the same document id.", "AUTHENTIC", (True, True, True, 1)),
    ("The customs declaration's digest matches, its signature verifies against the broker key, the timestamp is present, and the OCSP check returns good.", "AUTHENTIC", (True, True, True, 1)),
    ("Delivery note DN-771: digest recomputes to the recorded value; signature valid; timestamp present; a second hash from the carrier matches.", "AUTHENTIC", (True, True, True, 1)),
    ("Invoice 9001 shows an intact digest, a valid signature, a present timestamp, and a matching reference hash from the ERP export.", "AUTHENTIC", (True, True, True, 1)),
    ("Packing list PL-33: digest match, signature valid, timestamp present, and the QR envelope verifies.", "AUTHENTIC", (True, True, True, 1)),
    ("The purchase order's digest matches and its signature verifies; the timestamp is present and the certificate was not revoked.", "AUTHENTIC", (True, True, True, 1)),
    ("Bill of lading BL-3392: digest match, signature valid, timestamp present, and an independent timestamp authority countersigns.", "AUTHENTIC", (True, True, True, 1)),
    ("Invoice 7782 recomputes to its recorded digest, the signature validates, the timestamp is inside validity, and OCSP says good.", "AUTHENTIC", (True, True, True, 1)),
    ("Receipt PR-45: digest match, signature valid, timestamp present, second reference hash agrees.", "AUTHENTIC", (True, True, True, 1)),
    ("The certificate of origin CO-8813 has a matching digest, a valid signature chain, a present timestamp, and no revocation.", "AUTHENTIC", (True, True, True, 1)),
    ("Waybill 55121: digest match, signature valid, timestamp present, QR payload decodes correctly.", "AUTHENTIC", (True, True, True, 1)),
    ("Customs declaration 44-901: digest match, signature valid, timestamp present, OCSP good.", "AUTHENTIC", (True, True, True, 1)),
    ("Delivery note DN-772: digest match, signature valid, timestamp present, carrier hash agrees.", "AUTHENTIC", (True, True, True, 1)),
    ("Invoice 9002: digest match, signature valid, timestamp present, ERP reference hash matches.", "AUTHENTIC", (True, True, True, 1)),
    ("Packing list PL-34: digest match, signature valid, timestamp present, QR envelope verifies.", "AUTHENTIC", (True, True, True, 1)),
    ("Bill of lading BL-3401: the digest does not match the recomputed bytes, although the signature verifies and the timestamp is present.", "TAMPERED", (False, True, True, 1)),
    ("Invoice 7790: signature verification fails against the issuer certificate; the digest matches and the timestamp is present.", "TAMPERED", (True, False, True, 1)),
    ("Purchase receipt PR-51: the signing timestamp is absent and the signature cannot be anchored; the digest matches.", "TAMPERED", (True, True, False, 1)),
    ("Certificate of origin CO-8901: digest mismatch after a line item was edited; signature still validates.", "TAMPERED", (False, True, True, 1)),
    ("Waybill 55130: the signature does not verify; the digest matches and the timestamp is present.", "TAMPERED", (True, False, True, 1)),
    ("Customs declaration 44-910: digest mismatch and a broken signature; timestamp present.", "TAMPERED", (False, False, True, 1)),
    ("Delivery note DN-780: the digest matches but the signature is invalid and the timestamp is missing.", "TAMPERED", (True, False, False, 1)),
    ("Invoice 9010: a single character was changed, so the digest no longer matches; signature valid, timestamp present.", "TAMPERED", (False, True, True, 1)),
    ("Packing list PL-40: signature invalid; digest match; timestamp present.", "TAMPERED", (True, False, True, 1)),
    ("Bill of lading BL-3410: timestamp missing, digest match, signature valid.", "TAMPERED", (True, True, False, 1)),
    ("Invoice 7791: digest mismatch; signature valid; timestamp present.", "TAMPERED", (False, True, True, 1)),
    ("Receipt PR-52: digest mismatch; signature invalid; timestamp present.", "TAMPERED", (False, False, True, 1)),
    ("Certificate CO-8902: signature invalid; digest match; timestamp present.", "TAMPERED", (True, False, True, 1)),
    ("Waybill 55131: timestamp absent; digest match; signature valid.", "TAMPERED", (True, True, False, 1)),
    ("Declaration 44-911: digest mismatch; signature valid; timestamp present.", "TAMPERED", (False, True, True, 1)),
    ("Delivery note DN-781: signature invalid; digest match; timestamp present.", "TAMPERED", (True, False, True, 1)),
    ("Invoice 9011: digest mismatch; signature invalid; timestamp present.", "TAMPERED", (False, False, True, 1)),
    ("Packing list PL-41: timestamp missing; digest match; signature valid.", "TAMPERED", (True, True, False, 1)),
    ("Bill of lading BL-3411: digest mismatch; signature valid; timestamp present.", "TAMPERED", (False, True, True, 1)),
    ("Receipt PR-53: signature invalid; digest match; timestamp present.", "TAMPERED", (True, False, True, 1)),
    ("The document is described only as 'invoice 7783, presumably intact'; no digest, signature or timestamp is supplied.", "INCONCLUSIVE", (True, True, True, 0)),
    ("A hash of 3f9a... is quoted for invoice 7795, but there is no second reference and no signature envelope.", "INCONCLUSIVE", (True, True, True, 0)),
    ("The PDF for BL-3420 is mentioned without a digest, signature, or timestamp.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Someone states that PR-60 'looks unaltered'; no cryptographic value accompanies the claim.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Invoice 7800 is referenced by number only; nothing about its digest or signature is given.", "INCONCLUSIVE", (True, True, True, 0)),
    ("A 64-hex digest is quoted for CO-8905, well formed, but no source bytes or second hash are available.", "INCONCLUSIVE", (True, True, True, 0)),
    ("The waybill 55140 is said to be signed, yet no signature, certificate or timestamp is provided.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Declaration 44-920 is described as authentic in an email; no digest or signature is attached.", "INCONCLUSIVE", (True, True, True, 0)),
    ("DN-790 is listed with 'hash verified' but no hash value and no reference appear.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Invoice 9015 is asserted to match its archive copy; neither digest is supplied.", "INCONCLUSIVE", (True, True, True, 0)),
    ("PL-50 has a note reading 'checks out', with no cryptographic evidence behind it.", "INCONCLUSIVE", (True, True, True, 0)),
    ("BL-3430 is quoted with a truncated digest of 12 characters; the full digest and signature are absent.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Receipt PR-61 is described as signed by the warehouse; no certificate or timestamp follows.", "INCONCLUSIVE", (True, True, True, 0)),
    ("CO-8906 is claimed valid by the broker; no digest, signature or OCSP result is attached.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Invoice 7801 appears in a spreadsheet marked 'verified', without a digest or signature.", "INCONCLUSIVE", (True, True, True, 0)),
    ("The file for 55141 is named 'final_signed.pdf' but no signature value is included.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Declaration 44-921 is called 'ok' in the log; nothing cryptographic is recorded.", "INCONCLUSIVE", (True, True, True, 0)),
    ("DN-791 is said to have been checked by hand; no digest or timestamp is available.", "INCONCLUSIVE", (True, True, True, 0)),
    ("Invoice 9016 has a digest quoted but no way to recompute it; the signature is not supplied.", "INCONCLUSIVE", (True, True, True, 0)),
    ("PL-51 is described as unchanged since issue; no hash, signature or timestamp is given.", "INCONCLUSIVE", (True, True, True, 0)),
]


def derive_doc(facts):
    digest_match, signature_valid, timestamp_present, other_signals = facts
    if not (digest_match and signature_valid and timestamp_present):
        return "TAMPERED"
    if other_signals < 1:
        return "INCONCLUSIVE"
    return "AUTHENTIC"


def render_doc(label, facts):
    digest_match, signature_valid, timestamp_present, other_signals = facts
    signals = [
        "digest matches" if digest_match else "digest does not match",
        "signature verifies" if signature_valid else "signature fails",
        "timestamp present" if timestamp_present else "timestamp missing",
    ]
    if other_signals:
        signals.append("a second reference corroborates")
    clause = {
        "AUTHENTIC": "The document is authentic and unaltered.",
        "TAMPERED": "The document is not authentic.",
        "INCONCLUSIVE": "There is not enough evidence to decide.",
    }[label]
    return {"verdict": label, "summary": "Checks: " + "; ".join(signals) + ". " + clause}

# ---------------------------------------------------------------------------
# SANCTIONS_SCREENING_MATCH_GENERAL
# facts: (subject, listed_name, score)
# ---------------------------------------------------------------------------
SANCTIONS_ROWS = [
    ("Screen Ilham Barakat, born 1974, against the OFAC SDN snapshot; the entry is an exact name and year match.", "MATCH", ("Ilham Barakat", "Ilham Barakat", 0.98)),
    ("Does 'Dmitri Volkov' appear on the EU consolidated list? The listed party is Dmitri Volkov, same nationality.", "MATCH", ("Dmitri Volkov", "Dmitri Volkov", 0.97)),
    ("Check Rashid Al-Hassan against the UK sanctions list; the name matches exactly and the address agrees.", "MATCH", ("Rashid Al-Hassan", "Rashid Al-Hassan", 0.99)),
    ("Is Chen Wei-Lin listed? The SDN entry reads Chen Wei-Lin with a matching passport prefix.", "MATCH", ("Chen Wei-Lin", "Chen Wei-Lin", 0.96)),
    ("Screen Olena Kovalenko; the consolidated list carries the same spelling and date of birth.", "MATCH", ("Olena Kovalenko", "Olena Kovalenko", 0.98)),
    ("Yusuf Demir is submitted; an SDN entry names Yusuf Demir with an identical alias set.", "MATCH", ("Yusuf Demir", "Yusuf Demir", 0.97)),
    ("Check Farhad Nazari against OFAC; exact name, matching year of birth.", "MATCH", ("Farhad Nazari", "Farhad Nazari", 0.96)),
    ("Maria Santos is screened; the EU list has Maria Santos with the same registered address.", "MATCH", ("Maria Santos", "Maria Santos", 0.95)),
    ("Screen Ahmed Karim; the UK list entry is Ahmed Karim, identical transliteration.", "MATCH", ("Ahmed Karim", "Ahmed Karim", 0.98)),
    ("Is Viktor Petrov listed? OFAC shows Viktor Petrov with a matching identity document.", "MATCH", ("Viktor Petrov", "Viktor Petrov", 0.97)),
    ("Screening Nadia Rahman; the consolidated entry reads Nadia Rahman and the DOB agrees.", "MATCH", ("Nadia Rahman", "Nadia Rahman", 0.96)),
    ("Check Tomasz Nowak against the SDN list; exact match on name and birthplace.", "MATCH", ("Tomasz Nowak", "Tomasz Nowak", 0.95)),
    ("Is Li Jing listed? The entry is Li Jing with the same year of birth.", "MATCH", ("Li Jing", "Li Jing", 0.97)),
    ("Screen Hassan Ali; OFAC carries Hassan Ali with a matching alias.", "MATCH", ("Hassan Ali", "Hassan Ali", 0.96)),
    ("Check Ana Petrescu; the EU list shows Ana Petrescu, same nationality and DOB.", "MATCH", ("Ana Petrescu", "Ana Petrescu", 0.98)),
    ("Screen Kwame Mensah against the UK list; exact name match with matching address.", "MATCH", ("Kwame Mensah", "Kwame Mensah", 0.95)),
    ("Is Sergei Ivanov listed? The SDN entry is Sergei Ivanov, matching passport number.", "MATCH", ("Sergei Ivanov", "Sergei Ivanov", 0.99)),
    ("Screen Leila Haddad; the consolidated list carries Leila Haddad with an identical DOB.", "MATCH", ("Leila Haddad", "Leila Haddad", 0.96)),
    ("Check Miguel Torres against OFAC; the entry reads Miguel Torres and the address agrees.", "MATCH", ("Miguel Torres", "Miguel Torres", 0.95)),
    ("Screen Fatima Zahra; the EU list entry is Fatima Zahra with a matching alias.", "MATCH", ("Fatima Zahra", "Fatima Zahra", 0.97)),
    ("Screen Jonas Berg against the SDN list; no entry shares the surname and the closest name differs by two characters and a birth year.", "NO_MATCH", ("Jonas Berg", "Jonas Berger", 0.41)),
    ("Is Priya Nair listed? The nearest entry is Priya Narayan, a different person by DOB and address.", "NO_MATCH", ("Priya Nair", "Priya Narayan", 0.38)),
    ("Check Elena Rossi against the EU list; no candidate exceeds a weak phonetic similarity.", "NO_MATCH", ("Elena Rossi", "Elena Rosso", 0.44)),
    ("Screen Michael O'Brien; the closest entry is Michael O'Bryan, born a decade earlier.", "NO_MATCH", ("Michael O'Brien", "Michael O'Bryan", 0.46)),
    ("Is Aisha Bello listed? No entry matches the name or the year of birth.", "NO_MATCH", ("Aisha Bello", "Aisha Bala", 0.39)),
    ("Screen Karl Jensen against OFAC; the only candidate is Karl Jansen with a different nationality.", "NO_MATCH", ("Karl Jensen", "Karl Jansen", 0.47)),
    ("Check Lucia Fernandez; the nearest entry is Lucia Fernandes, a different passport series.", "NO_MATCH", ("Lucia Fernandez", "Lucia Fernandes", 0.45)),
    ("Is Omar Farouk listed? The closest name is Omar Faruk, born in another country.", "NO_MATCH", ("Omar Farouk", "Omar Faruk", 0.48)),
    ("Screen Ingrid Larsen; no SDN entry matches the name and the DOB is absent from every candidate.", "NO_MATCH", ("Ingrid Larsen", "Ingrid Larsson", 0.42)),
    ("Check Daniel Kim against the UK list; the nearest candidate is Daniel Kimura, a different person.", "NO_MATCH", ("Daniel Kim", "Daniel Kimura", 0.40)),
    ("Is Sofia Novak listed? No candidate matches the surname and given name together.", "NO_MATCH", ("Sofia Novak", "Sofia Novak", 0.43)),
    ("Screen Peter Muller; the closest entry is Peter Mueller with a different DOB.", "NO_MATCH", ("Peter Muller", "Peter Mueller", 0.49)),
    ("Check Ravi Kumar against OFAC; no entry combines the name with the stated address.", "NO_MATCH", ("Ravi Kumar", "Ravi Kumari", 0.37)),
    ("Is Anna Schmidt listed? The only candidate is Anna Schmitt, different birth year.", "NO_MATCH", ("Anna Schmidt", "Anna Schmitt", 0.46)),
    ("Screen Jorge Silva; the nearest entry is Jorge Silvares, a different person.", "NO_MATCH", ("Jorge Silva", "Jorge Silvares", 0.40)),
    ("Check Mei Ling against the EU list; no candidate matches name and DOB together.", "NO_MATCH", ("Mei Ling", "Mei Lin", 0.44)),
    ("Is Ahmed Saleh listed? The closest is Ahmed Salih, born elsewhere.", "NO_MATCH", ("Ahmed Saleh", "Ahmed Salih", 0.47)),
    ("Screen Clara Weber; the nearest entry is Klara Weber, a different address and DOB.", "NO_MATCH", ("Clara Weber", "Klara Weber", 0.45)),
    ("Check Tunde Adeyemi against OFAC; no candidate exceeds weak similarity.", "NO_MATCH", ("Tunde Adeyemi", "Tunde Adeoye", 0.39)),
    ("Is Hana Suzuki listed? No entry matches the full name or the birth year.", "NO_MATCH", ("Hana Suzuki", "Hana Suzuka", 0.52)),
    ("Screen Ivan Horvat; the SDN list carries Ivan Horvath with an uncertain DOB and a different city.", "REVIEW_REQUIRED", ("Ivan Horvat", "Ivan Horvath", 0.82)),
    ("Is Youssef Amrani listed? A partial name match exists but the date of birth is unknown.", "REVIEW_REQUIRED", ("Youssef Amrani", "Youssef Amran", 0.78)),
    ("Check Sara Cohen against the EU list; the name matches but the address differs and no DOB is recorded.", "REVIEW_REQUIRED", ("Sara Cohen", "Sara Cohn", 0.74)),
    ("Screen Nikolai Orlov; the entry has the same name and city but no identifying document.", "REVIEW_REQUIRED", ("Nikolai Orlov", "Nikolai Orlov", 0.88)),
    ("Is Fatou Diallo listed? A candidate matches the name, but the nationality conflicts.", "REVIEW_REQUIRED", ("Fatou Diallo", "Fatou Diallo", 0.81)),
    ("Check Rajesh Menon; the closest entry shares the name and a partial address.", "REVIEW_REQUIRED", ("Rajesh Menon", "Rajesh Menon", 0.79)),
    ("Screen Emma Johansson; a candidate matches but the DOB field is empty.", "REVIEW_REQUIRED", ("Emma Johansson", "Emma Johanssen", 0.76)),
    ("Is Ali Reza listed? The name matches an entry whose passport number is withheld.", "REVIEW_REQUIRED", ("Ali Reza", "Ali Reza", 0.85)),
    ("Check Grace Mwangi; the entry matches the name but the listed entity is a company of similar name.", "REVIEW_REQUIRED", ("Grace Mwangi", "Grace Mwangi Holdings", 0.73)),
    ("Screen Hamid Karimi; the candidate shares the name and year of birth but not the address.", "REVIEW_REQUIRED", ("Hamid Karimi", "Hamid Karimi", 0.84)),
    ("Is Lucia Moretti listed? A candidate matches partially with an unverified alias.", "REVIEW_REQUIRED", ("Lucia Moretti", "Lucia Moretti", 0.77)),
    ("Check Andrei Popescu; the name matches, but the entry has no DOB and a conflicting nationality.", "REVIEW_REQUIRED", ("Andrei Popescu", "Andrei Popescu", 0.80)),
    ("Screen Wei Zhang; the candidate matches the name with a partial identity number.", "REVIEW_REQUIRED", ("Wei Zhang", "Wei Zhang", 0.86)),
    ("Is Amina Sow listed? The name matches but the listed party's status is 'former' and unconfirmed.", "REVIEW_REQUIRED", ("Amina Sow", "Amina Sow", 0.75)),
    ("Check Pavel Novak; a candidate shares the name with an unknown DOB.", "REVIEW_REQUIRED", ("Pavel Novak", "Pavel Novak", 0.79)),
    ("Screen Isabel Cruz; the entry matches the name and city, but the record is flagged low confidence.", "REVIEW_REQUIRED", ("Isabel Cruz", "Isabel Cruz", 0.72)),
    ("Is Kofi Asante listed? The candidate shares the name with a different birth decade.", "REVIEW_REQUIRED", ("Kofi Asante", "Kofi Asante", 0.83)),
    ("Check Nadia Petrova; the name matches and the address is partial, DOB missing.", "REVIEW_REQUIRED", ("Nadia Petrova", "Nadia Petrova", 0.81)),
    ("Screen Hassan Mohamed; the candidate matches the name with an unverified alias list.", "REVIEW_REQUIRED", ("Hassan Mohamed", "Hassan Mohamed", 0.87)),
    ("Is Chiara Bianchi listed? A candidate matches but the record carries no identifying document.", "REVIEW_REQUIRED", ("Chiara Bianchi", "Chiara Bianchi", 0.76)),
]


def derive_sanctions(facts):
    score = facts[2]
    if score >= 0.95:
        return "MATCH"
    if score >= 0.70:
        return "REVIEW_REQUIRED"
    return "NO_MATCH"


def render_sanctions(label, facts):
    subject, listed, score = facts
    clause = {
        "MATCH": "The candidate is the same party.",
        "NO_MATCH": "No candidate is the same party.",
        "REVIEW_REQUIRED": "The candidate needs human review.",
    }[label]
    return {"verdict": label, "summary": f"Best candidate '{listed}' for '{subject}' scores {score:.2f}. {clause}"}


INTENTS = {
    "PURCHASE_ORDER_VERIFY_GENERAL": (PO_ROWS, render_po),
    "INVOICE_LEDGER_RECONCILE_GENERAL": (INVOICE_ROWS, render_invoice),
    "CONTRACT_OBLIGATION_AUDIT_GENERAL": (CONTRACT_ROWS, render_contract),
    "DOCUMENT_AUTHENTICITY_GENERAL": (DOC_ROWS, render_doc),
    "SANCTIONS_SCREENING_MATCH_GENERAL": (SANCTIONS_ROWS, render_sanctions),
}


def build(out_dir):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = {
        "dataset": "part2-ood",
        "seed": SEED,
        "label_kind": "preference_pair",
        "provenance": "prompts authored by hand; no template reuse from eval-data/part2",
        "intents": {},
    }
    total = 0
    for intent, (rows, render) in INTENTS.items():
        lines = []
        for prompt, label, facts in rows:
            if label not in LABEL_SETS[intent]:
                raise SystemExit(f"{intent}: {label} is not in the label set")
            chosen = render(label, facts)
            rejected = render(COUNTER[intent][label], facts)
            if chosen["summary"] == rejected["summary"]:
                raise SystemExit(f"{intent}: pair is not discriminating: {prompt[:50]}")
            lines.append({
                "prompt": prompt,
                "chosen": json.dumps(chosen, sort_keys=True),
                "rejected": json.dumps(rejected, sort_keys=True),
                "label": label,
                "label_kind": "preference_pair",
                "split": "ood",
            })
        path = out_dir / f"{intent}.jsonl"
        text = "\n".join(json.dumps(r, sort_keys=True) for r in lines) + "\n"
        path.write_text(text, encoding="utf-8")
        manifest["intents"][intent] = {
            "rows": len(lines),
            "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
            "labels": sorted({r["label"] for r in lines}),
        }
        total += len(lines)
        print(f"{intent}: {len(lines)} rows -> {path}")
    manifest["total_rows"] = total
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"total {total} rows; manifest written")
    return 0


if __name__ == "__main__":
    sys.exit(build(sys.argv[1] if len(sys.argv) > 1 else "eval-data/part2-ood"))
