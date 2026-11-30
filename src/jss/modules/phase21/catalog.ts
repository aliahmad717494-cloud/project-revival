// @ts-nocheck
/** Phase 21 client catalog — GENERATED from server/lib/phase21-features.js (single source of truth).
 * Regenerate after any server catalog change (see docs/PHASE21-50-FEATURES-2026-11-22.md).
 * Do not hand-edit the entries — edit the server catalog and regenerate.
 */
export interface Phase21Field { name: string; label: string; type: 'text' | 'number' | 'date' | 'select' | 'textarea' | 'json'; placeholder?: string; options?: string[]; }
export interface Phase21Feature { key: string; name: string; category: string; description: string; fields: Phase21Field[]; }
export const PHASE21_CLIENT_CATALOG: Phase21Feature[] = [
  {
    "key": "p21_qibla_direction",
    "name": "Qibla Direction",
    "category": "islamic",
    "description": "Qibla bearing from your city or coordinates (Aladhan, free; local great-circle fallback).",
    "fields": [
      {
        "name": "city",
        "label": "City",
        "type": "text",
        "placeholder": "Lahore"
      },
      {
        "name": "latitude",
        "label": "Latitude (optional)",
        "type": "number"
      },
      {
        "name": "longitude",
        "label": "Longitude (optional)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_prayer_countdown",
    "name": "Next Prayer Countdown",
    "category": "islamic",
    "description": "Minutes until the next prayer, from live Aladhan prayer times.",
    "fields": [
      {
        "name": "city",
        "label": "City",
        "type": "text",
        "placeholder": "Karachi"
      }
    ]
  },
  {
    "key": "p21_sehri_iftar",
    "name": "Sehri & Iftar Times",
    "category": "islamic",
    "description": "Today's Sehri end (Fajr) and Iftar (Maghrib) times plus fasting duration.",
    "fields": [
      {
        "name": "city",
        "label": "City",
        "type": "text",
        "placeholder": "Karachi"
      }
    ]
  },
  {
    "key": "p21_islamic_events",
    "name": "Islamic Events Countdown",
    "category": "islamic",
    "description": "Days until Ramadan, Eid-ul-Fitr and Eid-ul-Adha (Hijri calendar; estimated, moon-sighting confirms).",
    "fields": []
  },
  {
    "key": "p21_tasbih_counter",
    "name": "Tasbih Counter",
    "category": "islamic",
    "description": "Digital tasbih with targets (33/99/100/500/1000) and a daily count saved per user.",
    "fields": [
      {
        "name": "count",
        "label": "Count to add",
        "type": "number",
        "placeholder": "33"
      },
      {
        "name": "target",
        "label": "Daily target",
        "type": "number",
        "placeholder": "100"
      }
    ]
  },
  {
    "key": "p21_dua_library",
    "name": "Daily Dua Library",
    "category": "islamic",
    "description": "Everyday duas in Arabic with Roman Urdu and English meanings.",
    "fields": [
      {
        "name": "search",
        "label": "Search duas",
        "type": "text"
      }
    ]
  },
  {
    "key": "p21_asma_ul_husna",
    "name": "Asma-ul-Husna (99 Names)",
    "category": "islamic",
    "description": "The 99 Names of Allah with English meanings.",
    "fields": [
      {
        "name": "search",
        "label": "Search names",
        "type": "text"
      }
    ]
  },
  {
    "key": "p21_silver_price",
    "name": "Silver Price (voice)",
    "category": "finance",
    "description": "Live silver price from the server cache, spoken with the L7 financial disclaimer.",
    "fields": []
  },
  {
    "key": "p21_brent_price",
    "name": "Brent Oil Price (voice)",
    "category": "finance",
    "description": "Live Brent crude price from the server cache, spoken with the L7 financial disclaimer.",
    "fields": []
  },
  {
    "key": "p21_savings_goal",
    "name": "Savings Goal Tracker",
    "category": "finance",
    "description": "Save towards a target: progress, months left and the monthly amount needed.",
    "fields": [
      {
        "name": "target",
        "label": "Target amount (Rs)",
        "type": "number"
      },
      {
        "name": "saved",
        "label": "Saved so far (Rs)",
        "type": "number"
      },
      {
        "name": "monthly",
        "label": "Monthly saving (Rs)",
        "type": "number"
      },
      {
        "name": "deadline",
        "label": "Deadline (optional)",
        "type": "date"
      }
    ]
  },
  {
    "key": "p21_debt_payoff",
    "name": "Debt Payoff Planner",
    "category": "finance",
    "description": "Snowball vs avalanche payoff order, months to debt-free and total interest.",
    "fields": [
      {
        "name": "debts",
        "label": "Debts (JSON: [{\"name\",\"balance\",\"apr\"}])",
        "type": "json"
      },
      {
        "name": "monthly",
        "label": "Monthly payment (Rs)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_salary_breakdown",
    "name": "Salary Breakdown (50/30/20)",
    "category": "finance",
    "description": "Split a monthly salary into needs / wants / savings.",
    "fields": [
      {
        "name": "salary",
        "label": "Monthly salary (Rs)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_gold_weight",
    "name": "Gold Weight Converter",
    "category": "finance",
    "description": "Convert gold weight between tola, masha, ratti, gram and grain.",
    "fields": [
      {
        "name": "amount",
        "label": "Amount",
        "type": "number"
      },
      {
        "name": "unit",
        "label": "Unit",
        "type": "select",
        "options": [
          "tola",
          "masha",
          "ratti",
          "gram",
          "grain"
        ]
      }
    ]
  },
  {
    "key": "p21_bill_split_settler",
    "name": "Bill Split Settler",
    "category": "finance",
    "description": "Who owes whom after shared expenses — net balances across the group.",
    "fields": [
      {
        "name": "expenses",
        "label": "Expenses (JSON: [{\"payer\",\"amount\",\"participants\":[\"A\",\"B\"]}])",
        "type": "json"
      }
    ]
  },
  {
    "key": "p21_loan_comparison",
    "name": "Loan Comparison",
    "category": "finance",
    "description": "Compare two or three loans side by side: EMI, total interest, total paid.",
    "fields": [
      {
        "name": "loans",
        "label": "Loans (JSON: [{\"name\",\"principal\",\"rate\",\"months\"}])",
        "type": "json"
      }
    ]
  },
  {
    "key": "p21_vaccination_schedule",
    "name": "Vaccination Schedule (Pakistan EPI)",
    "category": "health",
    "description": "Pakistan EPI childhood vaccination schedule by birth date: due, done and overdue.",
    "fields": [
      {
        "name": "birthDate",
        "label": "Child’s birth date",
        "type": "date"
      }
    ]
  },
  {
    "key": "p21_first_aid_guide",
    "name": "First Aid Guide",
    "category": "health",
    "description": "Offline first-aid steps for common emergencies. General information only, not medical advice.",
    "fields": [
      {
        "name": "search",
        "label": "Search (e.g. burn, bite)",
        "type": "text"
      }
    ]
  },
  {
    "key": "p21_bp_log",
    "name": "Blood Pressure Log",
    "category": "health",
    "description": "Log blood-pressure readings with AHA category and a trend over your own entries.",
    "fields": [
      {
        "name": "systolic",
        "label": "Systolic (upper)",
        "type": "number"
      },
      {
        "name": "diastolic",
        "label": "Diastolic (lower)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_sugar_log",
    "name": "Blood Sugar Log",
    "category": "health",
    "description": "Log fasting / post-meal glucose with general ranges. Not a diagnosis.",
    "fields": [
      {
        "name": "value",
        "label": "Glucose (mg/dL)",
        "type": "number"
      },
      {
        "name": "kind",
        "label": "Kind",
        "type": "select",
        "options": [
          "fasting",
          "post-meal"
        ]
      }
    ]
  },
  {
    "key": "p21_doctor_visits",
    "name": "Doctor Visit Log",
    "category": "health",
    "description": "Record doctor visits and the next appointment, with a reminder date.",
    "fields": []
  },
  {
    "key": "p21_allergy_profile",
    "name": "Allergy Profile",
    "category": "health",
    "description": "Your allergy list, stored and read back when you ask.",
    "fields": []
  },
  {
    "key": "p21_medicine_stock",
    "name": "Medicine Stock Tracker",
    "category": "health",
    "description": "Pills left and daily dose: days remaining and the reorder date.",
    "fields": [
      {
        "name": "name",
        "label": "Medicine name",
        "type": "text"
      },
      {
        "name": "pillsLeft",
        "label": "Pills left",
        "type": "number"
      },
      {
        "name": "dailyDose",
        "label": "Dose per day",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_packing_list",
    "name": "Packing List Builder",
    "category": "automation",
    "description": "A trip packing checklist by trip type, days and weather.",
    "fields": [
      {
        "name": "tripType",
        "label": "Trip type",
        "type": "select",
        "options": [
          "general",
          "umrah",
          "business",
          "beach",
          "mountain",
          "wedding"
        ]
      },
      {
        "name": "days",
        "label": "Days",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_meeting_agenda",
    "name": "Meeting Agenda Builder",
    "category": "automation",
    "description": "A timed agenda from a title, duration and topics.",
    "fields": [
      {
        "name": "title",
        "label": "Meeting title",
        "type": "text"
      },
      {
        "name": "minutes",
        "label": "Duration (minutes)",
        "type": "number"
      },
      {
        "name": "topics",
        "label": "Topics (one per line)",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "p21_daily_journal",
    "name": "Daily Journal",
    "category": "automation",
    "description": "Dated journal entries with a mood, searchable over your own entries.",
    "fields": []
  },
  {
    "key": "p21_reading_log",
    "name": "Reading Log",
    "category": "automation",
    "description": "Track books you are reading: pages read, progress and finish date.",
    "fields": []
  },
  {
    "key": "p21_subscription_tracker",
    "name": "Subscription Renewal Tracker",
    "category": "automation",
    "description": "Your own subscriptions (streaming, mobile, internet): renewal dates and monthly total.",
    "fields": []
  },
  {
    "key": "p21_warranty_tracker",
    "name": "Warranty Tracker",
    "category": "automation",
    "description": "Product warranties: expiry date and days left.",
    "fields": [
      {
        "name": "name",
        "label": "Product",
        "type": "text"
      },
      {
        "name": "purchaseDate",
        "label": "Purchase date",
        "type": "date"
      },
      {
        "name": "months",
        "label": "Warranty (months)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_document_expiry",
    "name": "Document Expiry Tracker",
    "category": "automation",
    "description": "CNIC, passport and licence expiry dates with days left and renewal status.",
    "fields": [
      {
        "name": "kind",
        "label": "Document",
        "type": "select",
        "options": [
          "CNIC",
          "Passport",
          "Driving licence",
          "Other"
        ]
      },
      {
        "name": "expiryDate",
        "label": "Expiry date",
        "type": "date"
      }
    ]
  },
  {
    "key": "p21_vehicle_service",
    "name": "Vehicle Service Log",
    "category": "automation",
    "description": "Bike/car service history and the next service due by date or kilometres.",
    "fields": [
      {
        "name": "lastKm",
        "label": "Odometer at last service (km)",
        "type": "number"
      },
      {
        "name": "currentKm",
        "label": "Current odometer (km)",
        "type": "number"
      },
      {
        "name": "intervalKm",
        "label": "Service interval (km)",
        "type": "number",
        "placeholder": "5000"
      }
    ]
  },
  {
    "key": "p21_fuel_fill_log",
    "name": "Fuel Fill Log",
    "category": "automation",
    "description": "Log fill-ups by odometer and litres: real km/litre per fill and running average.",
    "fields": []
  },
  {
    "key": "p21_chore_rota",
    "name": "Chore Rota",
    "category": "automation",
    "description": "A weekly household chore rota shared fairly across family members.",
    "fields": [
      {
        "name": "members",
        "label": "Members (one per line)",
        "type": "textarea"
      },
      {
        "name": "chores",
        "label": "Chores (one per line)",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "p21_times_tables",
    "name": "Times Tables Practice",
    "category": "learning",
    "description": "Multiplication drills for children with instant scoring.",
    "fields": [
      {
        "name": "table",
        "label": "Which table (2–20)",
        "type": "number",
        "placeholder": "5"
      },
      {
        "name": "count",
        "label": "Questions",
        "type": "number",
        "placeholder": "5"
      }
    ]
  },
  {
    "key": "p21_word_of_day",
    "name": "Word of the Day (EN–UR)",
    "category": "learning",
    "description": "One English word a day with Urdu meaning and an example sentence.",
    "fields": []
  },
  {
    "key": "p21_typing_test",
    "name": "Typing Speed Test",
    "category": "learning",
    "description": "Type the passage: words per minute and accuracy, computed locally.",
    "fields": [
      {
        "name": "passage",
        "label": "Passage to type",
        "type": "textarea"
      },
      {
        "name": "typed",
        "label": "What you typed",
        "type": "textarea"
      },
      {
        "name": "seconds",
        "label": "Seconds taken",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_mental_math",
    "name": "Mental Math Trainer",
    "category": "learning",
    "description": "Timed arithmetic drills with instant scoring.",
    "fields": [
      {
        "name": "level",
        "label": "Level",
        "type": "select",
        "options": [
          "easy",
          "medium",
          "hard"
        ]
      },
      {
        "name": "count",
        "label": "Questions",
        "type": "number",
        "placeholder": "5"
      }
    ]
  },
  {
    "key": "p21_juz_tracker",
    "name": "Quran Juz Tracker",
    "category": "learning",
    "description": "Track Juz (Para) reading progress: done, remaining and daily pace.",
    "fields": [
      {
        "name": "dailyTarget",
        "label": "Juz per day (optional)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_travel_budget",
    "name": "Travel Budget Planner",
    "category": "travel",
    "description": "A trip budget by category: transport, stay, food and activities.",
    "fields": [
      {
        "name": "days",
        "label": "Days",
        "type": "number"
      },
      {
        "name": "transport",
        "label": "Transport (Rs)",
        "type": "number"
      },
      {
        "name": "stayPerNight",
        "label": "Stay per night (Rs)",
        "type": "number"
      },
      {
        "name": "foodPerDay",
        "label": "Food per day (Rs)",
        "type": "number"
      },
      {
        "name": "activities",
        "label": "Activities (Rs)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_jet_lag",
    "name": "Jet Lag Planner",
    "category": "travel",
    "description": "A sleep-shift plan before a flight from the time-zone difference.",
    "fields": [
      {
        "name": "hourDifference",
        "label": "Time difference (hours)",
        "type": "number"
      },
      {
        "name": "direction",
        "label": "Direction",
        "type": "select",
        "options": [
          "east",
          "west"
        ]
      }
    ]
  },
  {
    "key": "p21_pk_holidays",
    "name": "Pakistan Public Holidays",
    "category": "travel",
    "description": "Fixed-date Pakistan public holidays (Eid dates are moon-dependent and noted as such).",
    "fields": []
  },
  {
    "key": "p21_pk_city_distances",
    "name": "Pakistan City Distances",
    "category": "travel",
    "description": "Approximate road distances between major Pakistan cities.",
    "fields": [
      {
        "name": "from",
        "label": "From city",
        "type": "text",
        "placeholder": "Lahore"
      },
      {
        "name": "to",
        "label": "To city",
        "type": "text",
        "placeholder": "Islamabad"
      }
    ]
  },
  {
    "key": "p21_sms_templates",
    "name": "SMS Templates",
    "category": "communication",
    "description": "Ready message templates: Eid, birthday, condolence, business and thanks.",
    "fields": [
      {
        "name": "search",
        "label": "Search templates",
        "type": "text"
      }
    ]
  },
  {
    "key": "p21_email_templates",
    "name": "Email Draft Templates",
    "category": "communication",
    "description": "Formal email drafts: leave application, complaint, inquiry and follow-up.",
    "fields": [
      {
        "name": "search",
        "label": "Search templates",
        "type": "text"
      }
    ]
  },
  {
    "key": "p21_contact_groups",
    "name": "Contact Groups",
    "category": "communication",
    "description": "Group your contacts (family, work, friends) and list a group on demand.",
    "fields": [
      {
        "name": "group",
        "label": "Group to show (optional)",
        "type": "text"
      }
    ]
  },
  {
    "key": "p21_quotation_builder",
    "name": "Quotation Builder",
    "category": "business",
    "description": "A business quotation: items, tax, discount, validity and total.",
    "fields": [
      {
        "name": "items",
        "label": "Items (JSON: [{\"name\",\"qty\",\"price\"}])",
        "type": "json"
      },
      {
        "name": "taxPercent",
        "label": "Tax %",
        "type": "number"
      },
      {
        "name": "discount",
        "label": "Discount (Rs)",
        "type": "number"
      },
      {
        "name": "validDays",
        "label": "Valid for (days)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_shift_rota",
    "name": "Staff Shift Rota",
    "category": "business",
    "description": "A weekly staff shift rota from staff names and shift patterns.",
    "fields": [
      {
        "name": "staff",
        "label": "Staff (one per line)",
        "type": "textarea"
      },
      {
        "name": "shifts",
        "label": "Shifts (one per line)",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "p21_markup_margin",
    "name": "Markup / Margin Calculator",
    "category": "business",
    "description": "Convert between markup and margin, or price from cost plus markup.",
    "fields": [
      {
        "name": "cost",
        "label": "Cost price (Rs)",
        "type": "number"
      },
      {
        "name": "price",
        "label": "Selling price (Rs, optional)",
        "type": "number"
      },
      {
        "name": "markupPercent",
        "label": "Markup % (optional)",
        "type": "number"
      }
    ]
  },
  {
    "key": "p21_shop_price_compare",
    "name": "Shop Price Compare",
    "category": "business",
    "description": "Compare the same item across shops from prices you enter — cheapest highlighted.",
    "fields": [
      {
        "name": "item",
        "label": "Item",
        "type": "text"
      },
      {
        "name": "prices",
        "label": "Prices (JSON: [{\"shop\",\"price\"}])",
        "type": "json"
      }
    ]
  },
  {
    "key": "p21_my_usage",
    "name": "My Usage Summary",
    "category": "system",
    "description": "Your own usage today: Free-plan counts per feature and your saved Phase 21 entries.",
    "fields": []
  },
  {
    "key": "p21_plant_watering",
    "name": "Plant Watering Reminder",
    "category": "system",
    "description": "Watering schedule per plant: last watered, interval and next watering date.",
    "fields": [
      {
        "name": "name",
        "label": "Plant name",
        "type": "text"
      },
      {
        "name": "lastWatered",
        "label": "Last watered",
        "type": "date"
      },
      {
        "name": "intervalDays",
        "label": "Water every (days)",
        "type": "number",
        "placeholder": "7"
      }
    ]
  },
  {
    "key": "p21_pet_care",
    "name": "Pet Care Log",
    "category": "system",
    "description": "Log pet feeding, vet visits and vaccinations in one place.",
    "fields": []
  },
  {
    "key": "p21_charity_tracker",
    "name": "Charity Giving Tracker",
    "category": "system",
    "description": "Log sadaqah and charity giving with monthly and yearly totals.",
    "fields": []
  },
  {
    "key": "p21_sim_codes",
    "name": "SIM Balance Codes (Pakistan)",
    "category": "system",
    "description": "Balance-check USSD codes for Jazz, Telenor, Zong and Ufone, as published by the operators.",
    "fields": []
  },
  {
    "key": "p21_jamaat_times",
    "name": "Namaz Jamaat Times",
    "category": "system",
    "description": "Your mosque jamaat times, entered by you, with the next jamaat today.",
    "fields": []
  }
];
export const PHASE21_RECORD_FORMS: Record<string, Phase21Field[]> = {
  "p21_tasbih_counter": [
    {
      "name": "count",
      "label": "Count",
      "type": "number"
    },
    {
      "name": "target",
      "label": "Target",
      "type": "number"
    }
  ],
  "p21_bp_log": [
    {
      "name": "systolic",
      "label": "Systolic",
      "type": "number"
    },
    {
      "name": "diastolic",
      "label": "Diastolic",
      "type": "number"
    }
  ],
  "p21_sugar_log": [
    {
      "name": "value",
      "label": "Glucose (mg/dL)",
      "type": "number"
    },
    {
      "name": "kind",
      "label": "Kind",
      "type": "select",
      "options": [
        "fasting",
        "post-meal"
      ]
    }
  ],
  "p21_doctor_visits": [
    {
      "name": "doctor",
      "label": "Doctor",
      "type": "text"
    },
    {
      "name": "reason",
      "label": "Reason",
      "type": "text"
    },
    {
      "name": "nextVisit",
      "label": "Next visit (date)",
      "type": "date"
    }
  ],
  "p21_allergy_profile": [
    {
      "name": "allergies",
      "label": "Allergies (comma separated)",
      "type": "text"
    },
    {
      "name": "notes",
      "label": "Notes",
      "type": "text"
    }
  ],
  "p21_daily_journal": [
    {
      "name": "text",
      "label": "Entry",
      "type": "textarea"
    },
    {
      "name": "mood",
      "label": "Mood",
      "type": "select",
      "options": [
        "happy",
        "calm",
        "tired",
        "sad",
        "grateful",
        "stressed"
      ]
    }
  ],
  "p21_reading_log": [
    {
      "name": "title",
      "label": "Book title",
      "type": "text"
    },
    {
      "name": "pagesRead",
      "label": "Pages read",
      "type": "number"
    },
    {
      "name": "totalPages",
      "label": "Total pages",
      "type": "number"
    }
  ],
  "p21_subscription_tracker": [
    {
      "name": "name",
      "label": "Subscription",
      "type": "text"
    },
    {
      "name": "monthlyCost",
      "label": "Monthly cost (Rs)",
      "type": "number"
    },
    {
      "name": "renewalDate",
      "label": "Renewal date",
      "type": "date"
    }
  ],
  "p21_fuel_fill_log": [
    {
      "name": "odometer",
      "label": "Odometer (km)",
      "type": "number"
    },
    {
      "name": "litres",
      "label": "Litres",
      "type": "number"
    },
    {
      "name": "cost",
      "label": "Cost (Rs)",
      "type": "number"
    }
  ],
  "p21_juz_tracker": [
    {
      "name": "juz",
      "label": "Juz completed (1–30)",
      "type": "number"
    }
  ],
  "p21_pet_care": [
    {
      "name": "pet",
      "label": "Pet name",
      "type": "text"
    },
    {
      "name": "kind",
      "label": "Type",
      "type": "select",
      "options": [
        "feeding",
        "vet visit",
        "vaccination",
        "grooming"
      ]
    },
    {
      "name": "note",
      "label": "Note",
      "type": "text"
    }
  ],
  "p21_charity_tracker": [
    {
      "name": "amount",
      "label": "Amount (Rs)",
      "type": "number"
    },
    {
      "name": "recipient",
      "label": "Given to",
      "type": "text"
    }
  ],
  "p21_contact_groups": [
    {
      "name": "name",
      "label": "Name",
      "type": "text"
    },
    {
      "name": "phone",
      "label": "Phone",
      "type": "text"
    },
    {
      "name": "group",
      "label": "Group",
      "type": "text"
    }
  ],
  "p21_jamaat_times": [
    {
      "name": "mosque",
      "label": "Mosque",
      "type": "text"
    },
    {
      "name": "prayer",
      "label": "Prayer",
      "type": "select",
      "options": [
        "fajr",
        "dhuhr",
        "asr",
        "maghrib",
        "isha"
      ]
    },
    {
      "name": "time",
      "label": "Jamaat time (HH:MM)",
      "type": "text"
    }
  ]
};
