import fs from 'fs';
import { db } from './src/db/index.js'; // Adjust path if needed based on the new setup
import { users, bankAccounts, notifications, supportTickets, siteSettings, transactions, loginHistory } from './src/db/schema.js';

// Instructions: Run this script in your NEW environment after setting up the new database
// Usage: node restore_backup.js

async function restore() {
  try {
    console.log("Reading backup file...");
    const data = JSON.parse(fs.readFileSync('./database_backup.json', 'utf-8'));
    
    console.log("Restoring users...");
    if (data.users && data.users.length > 0) await db.insert(users).values(data.users).onConflictDoNothing();
    
    console.log("Restoring site_settings...");
    if (data.site_settings && data.site_settings.length > 0) await db.insert(siteSettings).values(data.site_settings).onConflictDoNothing();
    
    console.log("Restoring transactions...");
    if (data.transactions && data.transactions.length > 0) await db.insert(transactions).values(data.transactions).onConflictDoNothing();
    
    // Add other tables as needed...
    
    console.log("Restore complete!");
  } catch(e) {
    console.error("Error restoring:", e);
  }
}
restore(); // Uncomment to run
