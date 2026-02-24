import { BASE_URL, MONTHS_DATA } from "./constants";
import { chromium } from 'playwright-extra';
import { monthIndex } from "./types";
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { Locator } from "playwright-core";
import Database from 'better-sqlite3';
import { readFileSync } from "fs";

async function initDB(){
    const db = new Database('holidays.db');
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');

    const schemaSql = readFileSync('db-init.sql').toString();

    console.log(schemaSql)

    db.exec(schemaSql);

    return db;
}

const db = initDB()

async function getTextsFromLocators(locators: Locator[]): Promise<string[]> {
    if(!locators){
        return []
    }
    if(locators.length == 0){
        return []
    }
    const results = await Promise.all(
        locators.map(l => l.textContent())
    );
    return results.filter((text): text is string => text !== null && text.trim() !== '');
}

async function parsePageWithRetry(
    month_index: monthIndex, 
    day_number: number, 
    maxRetries: number = 3,
    currentRetry: number = 0
): Promise<void> {
    try {
        chromium.use(StealthPlugin());

        const browser = await chromium.launch({
            headless: true,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--disable-dev-shm-usage',
                '--no-sandbox',
                '--disable-web-security',
                '--disable-features=IsolateOrigins,site-per-process',
                '--disable-gpu',
            ],
        });

        const context = await browser.newContext({
            viewport: { width: 1280 + Math.floor(Math.random() * 100), height: 720 + Math.floor(Math.random() * 100) },
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            locale: 'ru-RU',
            timezoneId: 'Europe/Moscow',
            permissions: ['geolocation'],
        });

        const page = await context.newPage();

        const month_data = MONTHS_DATA[month_index];

        console.log(BASE_URL + "/" + month_data.name + "/" + day_number);

        await page.goto(BASE_URL + "/" + month_data.name + "/" + day_number,
            {
                timeout: 30000,
                waitUntil: 'domcontentloaded',
            }
        );

        const listing = page.locator('div.listing').first();
        const categoryDivs = await listing.locator('div').all();

        let groups: Locator[][] = [];
        let currentGroup: Locator[] = [];

        for (const locator of categoryDivs) {
            const classAttr = await locator.getAttribute('class');
            const isSeparator = classAttr?.split(' ').includes(`hr-hr_${month_data.category_splitter_name}`) || false;

            if (isSeparator) {
                groups.push(currentGroup);
                currentGroup = [];
            } else if (classAttr == 'main') {
                currentGroup.push(locator.locator('span[itemprop="text"]'));
            }
        }
        groups.push(currentGroup);

        if (groups.length == 4) {
            uploadCommonHolidays(await getTextsFromLocators(groups[0]!), month_index, day_number);
            uploadOrthodoxHolidays(await getTextsFromLocators(groups[1]!), month_index, day_number);
            uploadNationalHolidays(await getTextsFromLocators(groups[2]!), month_index, day_number);
            uploadNameHolidays(await getTextsFromLocators(groups[3]!), month_index, day_number);
        }
        if (groups.length == 3) {
            uploadCommonHolidays(await getTextsFromLocators(groups[0]!), month_index, day_number);
            uploadNationalHolidays(await getTextsFromLocators(groups[1]!), month_index, day_number);
            uploadNameHolidays(await getTextsFromLocators(groups[2]!), month_index, day_number);
        }

        const event_block = page.locator('div.event_block').first();
        const event_locators = await event_block.locator('div.event').all();

        await uploadEvents(await getTextsFromLocators(event_locators));
        await page.close();
        
    } catch (error) {
        const nextRetry = currentRetry + 1;
        
        if (nextRetry <= maxRetries) {            
            await new Promise(resolve => setTimeout(resolve, 2000));
            return parsePageWithRetry(month_index, day_number, maxRetries, nextRetry);
        } else {
            throw new Error(`Failed to parse page after ${maxRetries} retries: ${MONTHS_DATA[month_index].name}/${day_number}`);
        }
    }
}

async function parseRange(dateFrom: Date, dateTo: Date): Promise<void> {
    const startDate = new Date(dateFrom);
    const endDate = new Date(dateTo);

    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(0, 0, 0, 0);

    const currentDate = new Date(startDate);

    for (currentDate; currentDate <= endDate; currentDate.setDate(currentDate.getDate() + 1)) {
        const month = currentDate.getMonth()
        const dayOfMonth = currentDate.getDate()
        console.log(`Месяц: ${month}, День: ${dayOfMonth}`);
        await parsePageWithRetry(month as monthIndex, dayOfMonth)
        await new Promise(resolve => setTimeout(resolve, 2000))
    }
}

async function uploadCommonHolidays(holidays_names: string[], month_index: monthIndex, day_number: number): Promise<void>{
    const insertCommonHoliday = (await db).prepare('INSERT OR IGNORE INTO general_holidays (name, date) VALUES (? , ?)')
    for(const name of holidays_names){
        await insertCommonHoliday.run(name, `${day_number}.${month_index + 1 < 10 ? '0' + (month_index + 1) : month_index}`)
    }
}

async function uploadOrthodoxHolidays(holidays_names: string[], month_index: monthIndex, day_number: number): Promise<void>{
    const insertOrthodoxHoliday = (await db).prepare('INSERT OR IGNORE INTO orthodox_holidays (name, date) VALUES (? , ?)')
    for(const name of holidays_names){
        insertOrthodoxHoliday.run(name, `${day_number}.${month_index + 1 < 10 ? '0' + (month_index + 1) : month_index}`)
    }
}

async function uploadNationalHolidays(holidays_names: string[], month_index: monthIndex, day_number: number): Promise<void>{
    const insertNationalHoliday = (await db).prepare('INSERT OR IGNORE INTO national_holidays (name, date, holiday_original_name) VALUES (? , ? , ?)')
    const insertNation = (await db).prepare('INSERT OR IGNORE INTO countries (name) VALUES (?)')
    const insertNationalHolidayCountryLink = (await db).prepare('INSERT OR IGNORE INTO national_holidays_countries (holiday_name, country_name) VALUES (? , ?)')
    const selectCountry = (await db).prepare('SELECT * FROM countries WHERE name = ?')
    const selectNationalHoliday = (await db).prepare('SELECT * FROM national_holidays WHERE name = ?')

    for(const holiday of holidays_names){
        let holiday_country = []
        const holiday_parts = holiday.split(' - ')
        const holiday_name = holiday_parts[0]?.split(' (')[0] || holiday_parts[0]
        const holiday_original_name = holiday_parts[0]?.split(' (')[1]?.replace(')', '') || ''
        if(holiday_parts[1]?.split(', ')){
            for(const country of holiday_parts[1]?.split(', ')){
                holiday_country.push(country)
            }
        }else{
            holiday_country.push(holiday_parts[1])
        }
        if(holiday_country.length > 0){
            for(const country_name of holiday_country){
                if(await selectCountry.get(country_name)){
                    if(await selectNationalHoliday.get(holiday_name)){
                        insertNationalHolidayCountryLink.run(holiday_name, country_name)
                    }
                    else{
                        insertNationalHoliday.run(holiday_name, `${day_number}.${month_index + 1 < 10 ? '0' + (month_index + 1) : month_index}`, holiday_original_name)
                        insertNationalHolidayCountryLink.run(holiday_name, country_name)
                    }
                }else{
                    insertNation.run(country_name)
                    if(await selectNationalHoliday.get(holiday_name)){
                        insertNationalHolidayCountryLink.run(holiday_name, country_name)
                    }
                    else{
                        insertNationalHoliday.run(holiday_name, `${day_number}.${month_index + 1 < 10 ? '0' + (month_index + 1) : month_index}`, holiday_original_name)
                        insertNationalHolidayCountryLink.run(holiday_name, country_name)
                    }
                }
            }
        }
        else{
            insertNationalHoliday.run(holiday_name, `${day_number}.${month_index + 1 < 10 ? '0' + (month_index + 1) : month_index}`, holiday_original_name)
        }
    }
}

async function uploadNameHolidays(holidays_names: string[], month_index: monthIndex, day_number: number): Promise<void>{
    const insertNameHoliday = (await db).prepare('INSERT OR IGNORE INTO name_days (name, date) VALUES (? , ?)')
    for(const holiday of holidays_names){
        if(holiday.includes('Именины у ')){
            const names = holiday.replace('Именины у ', '').split(', ')
            for(const name of names){
                insertNameHoliday.run(`Именины ${name}`, `${day_number}.${month_index + 1 < 10 ? '0' + (month_index + 1) : month_index}`)
            }
        }
    }
}

async function uploadEvents(events: string[]): Promise<void>{
    const insertEvent = (await db).prepare('INSERT OR IGNORE INTO events (name, date) VALUES (? , ?)')
    for(const event of events){
        const split_event = event.split(' года ')
        const event_date = split_event[0]!.replace('• ', '')
        const event_name = split_event[1]!.charAt(0).toUpperCase() + split_event[1]!.slice(1);
        insertEvent.run(event_name, event_date)
    }
}

const parsingStartDate = new Date(2025, 2, 1)
const parsingEndDate = new Date(2025, 2, 31)

parseRange(parsingStartDate, parsingEndDate).then(async () => {(await db).close()})

