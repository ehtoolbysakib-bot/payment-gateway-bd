# Payment Gateway BD (bKash & Nagad)

Node.js + Express + MongoDB দিয়ে তৈরি পেমেন্ট গেটওয়ে।

## স্ট্যাক
- **Backend:** Node.js, Express
- **Database:** MongoDB (Mongoose) — connection string `db/database.js`-এ আছে
- **Frontend:** Static HTML/CSS/JS (`public/` ফোল্ডারে)

## চালানোর পদ্ধতি
```
npm install
node app.js
```
পোর্ট: `5000`

## পেজসমূহ
| পেজ | URL |
|-----|-----|
| হোমপেজ (পেমেন্ট শুরু) | `/` |
| bKash পেজ | `/bkash` |
| Nagad পেজ | `/nagad` |
| সাকসেস পেজ | `/success` |
| অ্যাডমিন প্যানেল | `/admin` |
| ডকুমেন্টেশন | `/docs` |

## অ্যাডমিন লগইন
Admin token: `admin123`
Token `routes/api.js`-এ `ADMIN_TOKEN` ভেরিয়েবলে পরিবর্তন করা যাবে।

## গুরুত্বপূর্ণ ফাইলসমূহ
- `db/database.js` — MongoDB connection string ও Mongoose models
- `routes/api.js` — সব API endpoint
- `app.js` — Express server entry point
- `public/` — সব frontend HTML ফাইল

## MongoDB Collections
- `orders` — পেমেন্ট অর্ডার
- `smslogs` — SMS webhook লগ
- `gatewayconfigs` — bKash/Nagad নম্বর কনফিগ

## User Preferences
- Database connection string সরাসরি কোডে (`db/database.js`) রাখতে হবে, environment variable নয়
