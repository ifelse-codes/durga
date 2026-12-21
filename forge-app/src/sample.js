// The sample customer requests a judge starts from: two per planted fault, in the customer's own words.
// `fault` is for tests only and never leaves this file.
const COMPLAINTS = [
  {
    id: 's01',
    from: 'Fiona M',
    summary: 'FERN10 works but lower case is refused',
    description: 'I used the code FERN10 in the basket and it took 10% off, thank you. When I typed fern10 in lower case on a second basket it said "Enter a valid discount code." I checked the spelling twice. Is the code only for capitals?',
    fault: 1,
  },
  {
    id: 's02',
    from: 'Raj P',
    summary: 'Discount code refused when pasted with spaces',
    description: 'I am trying to order a Studio Teapot for my sister. I pasted the code as " FERN10 " with a space either side, the way it came out of my notes, and the basket told me to enter a valid discount code. I deleted the spaces and it worked. Not everyone types neatly, so could the code be a bit more forgiving?',
    fault: 1,
  },
  {
    id: 's03',
    from: 'Helen T',
    summary: 'Charged £3.95 on an order of exactly £40.00',
    description: 'My basket had the Fernhill Mug at £18.00 and the Harvest Bowl at £22.00, so £40.00 exactly. Your product page says free delivery on orders of £40 or more, but the basket added £3.95 delivery and the total came to £43.95. I have not checked out because it does not seem right.',
    fault: 2,
  },
  {
    id: 's04',
    from: 'Owen B',
    summary: 'Free delivery promise not kept at £40',
    description: 'Tried to order a mug and a bowl, £18.00 + £22.00 = £40.00. Still charged £3.95 for delivery. The help page says delivery is free on orders of £40 or more. Which is it?',
    fault: 2,
  },
  {
    id: 's05',
    from: 'Priya S',
    summary: 'Basket empties when I close the tab',
    description: 'I put the Meadow Vase in my basket on my phone, closed the tab to answer a mesage, and when I opened the shop again the basket was empty. The same thing happened with a Sunday Plate the day before. I did not clear it myself.',
    fault: 3,
  },
  {
    id: 's06',
    from: 'Marcus D',
    summary: 'Basket gone after closing the browser',
    description: 'Filled my baskett with the Orchard Jug and two Speckled Egg Cups on Thursday evening, then closed the browser. Opened the shop again on Friday morning and the basket was empty. I had not placed an order or removed anything. I would have expected it to still be there the next morning.',
    fault: 3,
  },
  {
    id: 's07',
    from: 'Ellie W',
    summary: 'Search for mug finds nothing',
    description: 'On the shop page I typed Mug in the search box and the Fernhill Mug came up. Later I typed mug in lower case and got 0 products. The mug is in the shop, I saw it a minute earlier. I nearly gave up and ordered elsewhere.',
    fault: 4,
  },
  {
    id: 's08',
    from: 'Tom H',
    summary: 'Lower case search gives no results',
    description: 'Searched sunday plate in the search box and the shop said 0 products. Typed Sunday Plate with capitals and the Sunday Plate appeared. My keyboard was in lower case, that is all. The same thing happened when I searched for a mug.',
    fault: 4,
  },
  {
    id: 's09',
    from: 'Nadia K',
    summary: 'Postcode BA11AA refused at checkout',
    description: 'At checkout I entered my postcode as BA11AA, without the space, and got Enter a valid postcode. I tried again with the space, BA1 1AA, and it went through. My postcode has not changed, so the form should take it either way.',
    fault: 5,
  },
  {
    id: 's10',
    from: 'Gareth L',
    summary: 'Lower case postcode not accepted',
    description: 'Typed my postcode ba1 1aa in the checkout, all lower case, and the form said Enter a valid postcode. Changed it to BA1 1AA and it was accepted. I dont always notice the caps lock. Please make it work whichever way I type it.',
    fault: 5,
  },
  {
    id: 's11',
    from: 'Sophie R',
    summary: 'Teapot: only 2 left but basket took 5',
    description: 'The Studio Teapot page says Only 2 left. I clicked Add to basket five times to see what would happen, and the basket now shows 5 teapots at £48.00 each. I have not placed the order, but it let me go past 2.',
    fault: 6,
  },
  {
    id: 's12',
    from: 'Daniel C',
    summary: 'Window Planter sold past its stock',
    description: 'I wanted three Window Planters for the kitchen windowsill. The page said Only 3 left, so I added three, then tried a fourth and a fifth and it kept adding them. The basket shows 5. I only need three, but the shop should not offer more than it has.',
    fault: 6,
  },
];

const DIGITS = /^\d+$/;

function id(value, what) {
  const text = String(value ?? '');
  if (!DIGITS.test(text)) throw new Error(`${what} must be a number.`);
  return text;
}

function list(reply) {
  if (Array.isArray(reply)) return reply;
  if (!reply || typeof reply !== 'object') return [];
  return reply.values || reply.requestTypeFields || [];
}

async function findDesk(call, kvs) {
  const chosen = await kvs.get('desk');
  if (chosen !== undefined && chosen !== null && chosen !== '') return id(chosen, 'The service desk ID');
  const desks = list(await call('/rest/servicedeskapi/servicedesk', 'GET'));
  if (!desks.length) throw new Error('This site has no service desk. Create a service project first.');
  return id(desks[0].id, 'The service desk ID');
}

async function findType(call, desk) {
  const types = list(await call(`/rest/servicedeskapi/servicedesk/${desk}/requesttype`, 'GET'));
  for (const type of types) {
    const typeId = id(type.id, 'The request type ID');
    const fields = list(await call(`/rest/servicedeskapi/servicedesk/${desk}/requesttype/${typeId}/field`, 'GET'));
    const required = fields.filter((field) => field && field.required).map((field) => String(field.fieldId));
    if (required.includes('summary') && required.every((field) => field === 'summary' || field === 'description')) return typeId;
  }
  throw new Error('This service desk has no request type that asks only for a summary and description.');
}

/** Raises the sample requests that are not recorded yet, one at a time, remembering each key as it goes. */
async function addSampleData({ call, kvs, limit = 12 }) {
  const desk = await findDesk(call, kvs);
  const type = await findType(call, desk);
  const saved = await kvs.get('sample');
  const record = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
  const count = Number.isFinite(Number(limit)) ? Math.max(0, Math.floor(Number(limit))) : COMPLAINTS.length;
  for (const complaint of COMPLAINTS.slice(0, Math.min(COMPLAINTS.length, count))) {
    if (record[complaint.id]) continue;
    const made = await call('/rest/servicedeskapi/request', 'POST', {
      serviceDeskId: Number(desk),
      requestTypeId: Number(type),
      requestFieldValues: {
        summary: complaint.summary,
        description: `${complaint.description}\n\n- ${complaint.from}`,
      },
    });
    if (!made || !made.issueKey) throw new Error('Jira did not return a request key.');
    record[complaint.id] = String(made.issueKey);
    await kvs.set('sample', { ...record });
  }
  return {
    complaints: Object.keys(record).length,
    keys: COMPLAINTS.filter((complaint) => record[complaint.id]).map((complaint) => record[complaint.id]),
  };
}

module.exports = { COMPLAINTS, addSampleData };
