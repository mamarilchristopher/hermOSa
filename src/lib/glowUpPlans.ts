// Glow Up Year plans (CHRIS Dec 11 2026, v1.18.0). GENERATED from the A4 posters' checked schedules
// (Library: print/glow-up-year-a4/_source/bundles.json, app/gen_app.py). The same plans are in update-0130.
export type GlowPart = { code: string; name: string; sessions: number; commission: number; unit: number; base: string; weeks: number[] };
export type GlowPlan = { key: string; letter: "A" | "B" | "C"; track: string; tier: "Essential" | "Signature" | "Ultimate"; price: number; value: number; parts: GlowPart[] };
export const GLOW_PLANS: GlowPlan[] = [
 {
  "key": "A-39990",
  "letter": "A",
  "track": "Lift & V-Line",
  "tier": "Essential",
  "price": 3999000,
  "value": 4500000,
  "parts": [
   {
    "code": "VL",
    "name": "Ultra V Lift",
    "sessions": 1,
    "commission": 50000,
    "unit": 1000000,
    "base": "Ultra VLift",
    "weeks": [
     1
    ]
   },
   {
    "code": "M20",
    "name": "Mono thread lift (20 threads)",
    "sessions": 2,
    "commission": 30000,
    "unit": 600000,
    "base": "Additional Mono Thread (20pcs)",
    "weeks": [
     21,
     45
    ]
   },
   {
    "code": "HF",
    "name": "HIFU Face & Neck",
    "sessions": 2,
    "commission": 20000,
    "unit": 400000,
    "base": "Hifu Face and Neck",
    "weeks": [
     25,
     49
    ]
   },
   {
    "code": "FAC",
    "name": "Glass Skin Hydrafacial",
    "sessions": 12,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": [
     3,
     7,
     11,
     15,
     19,
     23,
     27,
     31,
     35,
     39,
     43,
     47
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 8,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     5,
     13,
     17,
     29,
     33,
     37,
     41,
     51
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "A-49990",
  "letter": "A",
  "track": "Lift & V-Line",
  "tier": "Signature",
  "price": 4999000,
  "value": 5746154,
  "parts": [
   {
    "code": "VL",
    "name": "Ultra V Lift",
    "sessions": 1,
    "commission": 50000,
    "unit": 1000000,
    "base": "Ultra VLift",
    "weeks": [
     1
    ]
   },
   {
    "code": "M20",
    "name": "Mono thread lift (20 threads)",
    "sessions": 2,
    "commission": 30000,
    "unit": 600000,
    "base": "Additional Mono Thread (20pcs)",
    "weeks": [
     21,
     45
    ]
   },
   {
    "code": "HF",
    "name": "HIFU Face & Neck",
    "sessions": 2,
    "commission": 20000,
    "unit": 400000,
    "base": "Hifu Face and Neck",
    "weeks": [
     25,
     49
    ]
   },
   {
    "code": "JAW",
    "name": "Jawtox",
    "sessions": 1,
    "commission": 45000,
    "unit": 900000,
    "base": "Jawtox",
    "weeks": [
     29
    ]
   },
   {
    "code": "VC",
    "name": "V-Contour",
    "sessions": 3,
    "commission": 5769,
    "unit": 115385,
    "base": "VContour",
    "weeks": [
     17,
     33,
     51
    ]
   },
   {
    "code": "FAC",
    "name": "Glass Skin Hydrafacial",
    "sessions": 12,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": [
     3,
     7,
     11,
     15,
     19,
     23,
     27,
     31,
     35,
     39,
     43,
     47
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 4,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     5,
     13,
     37,
     41
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "A-59990",
  "letter": "A",
  "track": "Lift & V-Line",
  "tier": "Ultimate",
  "price": 5999000,
  "value": 7030769,
  "parts": [
   {
    "code": "VL",
    "name": "Ultra V Lift",
    "sessions": 1,
    "commission": 50000,
    "unit": 1000000,
    "base": "Ultra VLift",
    "weeks": [
     1
    ]
   },
   {
    "code": "M30",
    "name": "Mono thread lift (30 threads)",
    "sessions": 2,
    "commission": 42500,
    "unit": 850000,
    "base": "Additional Mono Thread (30pcs)",
    "weeks": [
     21,
     45
    ]
   },
   {
    "code": "HF",
    "name": "HIFU Face & Neck",
    "sessions": 2,
    "commission": 20000,
    "unit": 400000,
    "base": "Hifu Face and Neck",
    "weeks": [
     25,
     49
    ]
   },
   {
    "code": "JAW",
    "name": "Jawtox",
    "sessions": 2,
    "commission": 45000,
    "unit": 900000,
    "base": "Jawtox",
    "weeks": [
     17,
     41
    ]
   },
   {
    "code": "VC",
    "name": "V-Contour",
    "sessions": 2,
    "commission": 5769,
    "unit": 115385,
    "base": "VContour",
    "weeks": [
     29,
     51
    ]
   },
   {
    "code": "FAC",
    "name": "Glass Skin Hydrafacial",
    "sessions": 12,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": [
     3,
     7,
     11,
     15,
     19,
     23,
     27,
     31,
     35,
     39,
     43,
     47
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 4,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     5,
     13,
     33,
     37
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "B-39990",
  "letter": "B",
  "track": "Skin Glow",
  "tier": "Essential",
  "price": 3999000,
  "value": 4500000,
  "parts": [
   {
    "code": "FAC",
    "name": "Glass Skin Hydrafacial",
    "sessions": 6,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": [
     6,
     15,
     24,
     32,
     41,
     50
    ]
   },
   {
    "code": "LQ",
    "name": "Lux Queen drip",
    "sessions": 24,
    "commission": 8000,
    "unit": 153846,
    "base": "Lux Queen Single Session",
    "weeks": [
     1,
     3,
     5,
     7,
     9,
     11,
     13,
     15,
     17,
     19,
     21,
     23,
     25,
     27,
     29,
     31,
     33,
     35,
     37,
     39,
     41,
     43,
     45,
     47
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 12,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     2,
     8,
     11,
     17,
     20,
     26,
     29,
     34,
     37,
     43,
     46,
     52
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "B-49990",
  "letter": "B",
  "track": "Skin Glow",
  "tier": "Signature",
  "price": 4999000,
  "value": 5792308,
  "parts": [
   {
    "code": "M20",
    "name": "Mono thread lift (20 threads)",
    "sessions": 1,
    "commission": 30000,
    "unit": 600000,
    "base": "Additional Mono Thread (20pcs)",
    "weeks": [
     21
    ]
   },
   {
    "code": "FAC",
    "name": "Glass Skin Hydrafacial",
    "sessions": 12,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": [
     3,
     7,
     11,
     15,
     19,
     23,
     27,
     31,
     35,
     39,
     43,
     47
    ]
   },
   {
    "code": "LQ",
    "name": "Lux Queen drip",
    "sessions": 24,
    "commission": 8000,
    "unit": 153846,
    "base": "Lux Queen Single Session",
    "weeks": [
     1,
     3,
     5,
     7,
     9,
     11,
     13,
     15,
     17,
     19,
     21,
     23,
     25,
     27,
     29,
     31,
     33,
     35,
     37,
     39,
     41,
     43,
     45,
     47
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 11,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     1,
     5,
     13,
     17,
     25,
     29,
     33,
     37,
     41,
     45,
     50
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "B-59990",
  "letter": "B",
  "track": "Skin Glow",
  "tier": "Ultimate",
  "price": 5999000,
  "value": 7023077,
  "parts": [
   {
    "code": "M20",
    "name": "Mono thread lift (20 threads)",
    "sessions": 1,
    "commission": 30000,
    "unit": 600000,
    "base": "Additional Mono Thread (20pcs)",
    "weeks": [
     21
    ]
   },
   {
    "code": "FAC",
    "name": "Glass Skin Hydrafacial",
    "sessions": 12,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": [
     3,
     7,
     11,
     15,
     19,
     23,
     27,
     31,
     35,
     39,
     43,
     47
    ]
   },
   {
    "code": "LQ",
    "name": "Lux Queen drip",
    "sessions": 32,
    "commission": 8000,
    "unit": 153846,
    "base": "Lux Queen Single Session",
    "weeks": [
     1,
     2,
     3,
     4,
     5,
     6,
     7,
     8,
     9,
     10,
     11,
     12,
     14,
     16,
     18,
     20,
     22,
     24,
     26,
     28,
     30,
     32,
     34,
     36,
     38,
     40,
     42,
     44,
     46,
     48,
     50,
     52
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 11,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     1,
     5,
     13,
     17,
     25,
     29,
     33,
     37,
     41,
     45,
     50
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "C-39990",
  "letter": "C",
  "track": "Body Sculpt",
  "tier": "Essential",
  "price": 3999000,
  "value": 4607692,
  "parts": [
   {
    "code": "BAR1",
    "name": "Barbie Arms 1st dose",
    "sessions": 2,
    "commission": 30000,
    "unit": 266667,
    "base": "Barbie Arms Trio",
    "weeks": [
     1,
     27
    ]
   },
   {
    "code": "BAR2",
    "name": "Barbie Arms 2nd dose",
    "sessions": 2,
    "commission": 5000,
    "unit": 266667,
    "base": "Barbie Arms Trio 2nd dose",
    "weeks": [
     3,
     29
    ]
   },
   {
    "code": "BAR3",
    "name": "Barbie Arms 3rd dose",
    "sessions": 2,
    "commission": 5000,
    "unit": 266666,
    "base": "Barbie Arms Trio 3rd dose",
    "weeks": [
     5,
     31
    ]
   },
   {
    "code": "HB",
    "name": "HIFU Arms",
    "sessions": 2,
    "commission": 25000,
    "unit": 500000,
    "base": "Hifu Arms",
    "weeks": [
     9,
     40
    ]
   },
   {
    "code": "MESO",
    "name": "Mesolipo Tummy",
    "sessions": 6,
    "commission": 10000,
    "unit": 200000,
    "base": "Mesolipo Arms/Tummy/Love Handle/ Backfat",
    "weeks": [
     13,
     15,
     17,
     19,
     21,
     23
    ]
   },
   {
    "code": "RFB",
    "name": "RF Body",
    "sessions": 6,
    "commission": 5769,
    "unit": 115385,
    "base": "RF Body Single Session",
    "weeks": [
     10,
     18,
     25,
     35,
     44,
     52
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 12,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     2,
     7,
     11,
     15,
     20,
     24,
     28,
     33,
     37,
     41,
     46,
     50
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "C-49990",
  "letter": "C",
  "track": "Body Sculpt",
  "tier": "Signature",
  "price": 4999000,
  "value": 5869231,
  "parts": [
   {
    "code": "BAR1",
    "name": "Barbie Arms 1st dose",
    "sessions": 2,
    "commission": 30000,
    "unit": 266667,
    "base": "Barbie Arms Trio",
    "weeks": [
     1,
     27
    ]
   },
   {
    "code": "BAR2",
    "name": "Barbie Arms 2nd dose",
    "sessions": 2,
    "commission": 5000,
    "unit": 266667,
    "base": "Barbie Arms Trio 2nd dose",
    "weeks": [
     3,
     29
    ]
   },
   {
    "code": "BAR3",
    "name": "Barbie Arms 3rd dose",
    "sessions": 2,
    "commission": 5000,
    "unit": 266666,
    "base": "Barbie Arms Trio 3rd dose",
    "weeks": [
     5,
     31
    ]
   },
   {
    "code": "SHO",
    "name": "Barbie Shoulder",
    "sessions": 1,
    "commission": 40000,
    "unit": 800000,
    "base": "Barbie Shoulder",
    "weeks": [
     44
    ]
   },
   {
    "code": "HB",
    "name": "HIFU Arms",
    "sessions": 2,
    "commission": 25000,
    "unit": 500000,
    "base": "Hifu Arms",
    "weeks": [
     9,
     40
    ]
   },
   {
    "code": "MESO",
    "name": "Mesolipo Tummy",
    "sessions": 6,
    "commission": 10000,
    "unit": 200000,
    "base": "Mesolipo Arms/Tummy/Love Handle/ Backfat",
    "weeks": [
     13,
     15,
     17,
     19,
     21,
     23
    ]
   },
   {
    "code": "RFB",
    "name": "RF Body",
    "sessions": 10,
    "commission": 5769,
    "unit": 115385,
    "base": "RF Body Single Session",
    "weeks": [
     8,
     12,
     18,
     22,
     25,
     33,
     37,
     42,
     47,
     52
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 12,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     2,
     7,
     11,
     15,
     20,
     24,
     28,
     33,
     37,
     41,
     46,
     50
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 },
 {
  "key": "C-59990",
  "letter": "C",
  "track": "Body Sculpt",
  "tier": "Ultimate",
  "price": 5999000,
  "value": 6984615,
  "parts": [
   {
    "code": "BAR1",
    "name": "Barbie Arms 1st dose",
    "sessions": 2,
    "commission": 30000,
    "unit": 266667,
    "base": "Barbie Arms Trio",
    "weeks": [
     1,
     27
    ]
   },
   {
    "code": "BAR2",
    "name": "Barbie Arms 2nd dose",
    "sessions": 2,
    "commission": 5000,
    "unit": 266667,
    "base": "Barbie Arms Trio 2nd dose",
    "weeks": [
     3,
     29
    ]
   },
   {
    "code": "BAR3",
    "name": "Barbie Arms 3rd dose",
    "sessions": 2,
    "commission": 5000,
    "unit": 266666,
    "base": "Barbie Arms Trio 3rd dose",
    "weeks": [
     5,
     31
    ]
   },
   {
    "code": "SHO",
    "name": "Barbie Shoulder",
    "sessions": 1,
    "commission": 40000,
    "unit": 800000,
    "base": "Barbie Shoulder",
    "weeks": [
     44
    ]
   },
   {
    "code": "HB",
    "name": "HIFU Arms",
    "sessions": 3,
    "commission": 25000,
    "unit": 500000,
    "base": "Hifu Arms",
    "weeks": [
     9,
     25,
     40
    ]
   },
   {
    "code": "MESO",
    "name": "Mesolipo Tummy",
    "sessions": 6,
    "commission": 10000,
    "unit": 200000,
    "base": "Mesolipo Arms/Tummy/Love Handle/ Backfat",
    "weeks": [
     13,
     15,
     17,
     19,
     21,
     23
    ]
   },
   {
    "code": "RFB",
    "name": "RF Body",
    "sessions": 12,
    "commission": 5769,
    "unit": 115385,
    "base": "RF Body Single Session",
    "weeks": [
     8,
     12,
     16,
     20,
     24,
     33,
     35,
     37,
     39,
     42,
     48,
     52
    ]
   },
   {
    "code": "BR",
    "name": "Brilliant drip",
    "sessions": 5,
    "commission": 4000,
    "unit": 76923,
    "base": "Brilliant Single Session",
    "weeks": [
     2,
     4,
     6,
     8,
     10
    ]
   },
   {
    "code": "SIG",
    "name": "FREE Signature Facial",
    "sessions": 12,
    "commission": 3846,
    "unit": 0,
    "base": "Signature facial",
    "weeks": [
     2,
     7,
     11,
     15,
     20,
     24,
     28,
     33,
     37,
     41,
     46,
     50
    ]
   },
   {
    "code": "BDAY",
    "name": "Birthday Glass Skin Hydrafacial",
    "sessions": 1,
    "commission": 5769,
    "unit": 115385,
    "base": "Glass Skin Hydrafacial",
    "weeks": []
   }
  ]
 }
];
