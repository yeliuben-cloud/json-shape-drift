// Fictional data shared by the portable app and CLI. See examples/ for the same inputs.
(function(root, sample) {
  if (typeof module === "object" && module.exports) module.exports = sample;
  else root.ShapeSample = sample;
})(this, {
  "before": {
    "cursor": "parcel_03",
    "orders": [
      {
        "id": "A-101",
        "buyer": {
          "name": "Ash"
        },
        "total": 38,
        "items": [
          {
            "sku": "ink",
            "qty": 2
          }
        ],
        "legacy": {
          "station": "W",
          "slot": 1
        }
      },
      {
        "id": "A-102",
        "buyer": {
          "name": "Robin"
        },
        "total": 17,
        "items": [
          {
            "sku": "pen",
            "qty": 1
          }
        ],
        "legacy": {
          "station": "N",
          "slot": 2
        },
        "promo": "north"
      },
      {
        "id": "A-103",
        "buyer": {
          "name": "Sam"
        },
        "total": 52,
        "items": [],
        "legacy": {
          "station": "N",
          "slot": 3
        }
      }
    ]
  },
  "after": {
    "cursor": "parcel_07",
    "orders": [
      {
        "id": "A-104",
        "buyer": {
          "name": "Lee"
        },
        "total": "32.00",
        "items": [],
        "priority": true
      },
      {
        "id": "A-105",
        "buyer": {},
        "total": 24,
        "items": [],
        "priority": true,
        "promo": "west"
      },
      {
        "id": "A-106",
        "buyer": null,
        "total": 41,
        "items": [],
        "priority": false
      },
      {
        "id": "A-107",
        "buyer": {
          "name": "Noor"
        },
        "total": 12,
        "items": [],
        "priority": false,
        "promo": "north"
      }
    ]
  }
});
