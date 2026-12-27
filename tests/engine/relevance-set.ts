/** Invented passages of a company, and questions with the one passage that answers each. */

export const passages: Record<string, string> = {
  leave:
    'Employees receive 28 days of paid leave per year. Unused days expire at the end of March of the following year.',
  sick: 'Anyone who is ill must inform their manager before 9 am. A certificate from a doctor is required from the third day.',
  remote:
    'Staff may work from home up to three days per week, as long as the team agrees and customers can reach them.',
  travel:
    'Train tickets are booked in second class. Flights need an approval if the destination is less than 600 km away.',
  expenses:
    'Receipts must be handed in within 30 days. Meals are refunded up to 35 euros per day without further proof.',
  password:
    'Accounts are locked after five wrong attempts. The help desk can unlock them after checking your identity.',
  backup:
    'A copy of all servers is made every night at 2 am and kept for 90 days in a second building.',
  incident:
    'On 14 May the online shop was unreachable for 47 minutes because a certificate had expired.',
  hiring:
    'The company plans to add twelve software developers and two designers to its team in Porto next year.',
  revenue2023:
    'Total sales reached 4.2 million euros in 2023, an increase of 12 percent compared with the previous year.',
  revenue2022: 'Total sales were 3.75 million euros in 2022, which was slightly below the plan.',
  profit:
    'After taxes and interest, 610,000 euros remained in 2023. Higher prices for energy reduced the margin.',
  marketing:
    'Spending on advertising was moved from printed magazines to social networks, where most new buyers come from.',
  churn:
    'One in nine subscribers cancelled their contract this year. Most of them named slow support as the reason.',
  support:
    'The average time until a customer gets a first reply fell from 11 hours to 4 hours after the new shift plan.',
  supplier:
    'Nordfeld GmbH delivers all batteries. The contract runs until June 2026 and is extended by one year unless it is terminated in writing three months earlier.',
  penalty:
    'For each week of late delivery the seller owes one percent of the order value, but never more than five percent.',
  warranty:
    'Defects are repaired free of charge for 24 months after the purchase. Damage caused by water is excluded.',
  lease:
    'The monthly rent for the warehouse in Lyon is 8,400 euros. The landlord pays for repairs of the roof.',
  safety:
    'Helmets and gloves are mandatory in the hall. Fire exits must be kept free of boxes at all times.',
  battery:
    'The pack stores 2.4 kWh, weighs 13 kg and is fully charged after five hours at a normal socket.',
  recall:
    'Bicycles of the model E-Trail 500 with serial numbers from ET5-20310 to ET5-20984 must be checked because the brake cable can loosen.',
  error:
    'If the display shows E-047, the motor is too hot. Switch it off and wait ten minutes before you ride on.',
  cleaning:
    'Wipe the frame with a damp cloth. Never use a pressure washer, because it drives moisture into the bearings.',
  meeting:
    'The board decided to postpone the launch in Spain to autumn, as the translation of the manual is not finished.',
  waste:
    'Cardboard goes to the blue container behind the kitchen. Old batteries are returned to the workshop.',
  training:
    'New colleagues attend a two day introduction in their first week and get a mentor for six months.',
  privacy:
    'Personal data of applicants is erased six months after the end of the selection, unless they agree to a longer storage.',
  invoice:
    'Invoice RE-2023-1187 of 18 September over 12,430.50 euros is due within 14 days without deduction.',
  survey:
    'In the yearly poll, 81 percent of the workforce said that they would recommend the company to friends.',
};

export const questions: [question: string, passage: string, kind: 'meaning' | 'exact'][] = [
  ['How many vacation days do I get?', 'leave', 'meaning'],
  ['What do I do when I have the flu?', 'sick', 'meaning'],
  ['Can I do my job from my house?', 'remote', 'meaning'],
  ['Am I allowed to go by plane for a short trip?', 'travel', 'meaning'],
  ['How do I get my money back for lunch with a client?', 'expenses', 'meaning'],
  ['I cannot log in any more', 'password', 'meaning'],
  ['Could we restore a file that was deleted last month?', 'backup', 'meaning'],
  ['Why did the website go down?', 'incident', 'meaning'],
  ['Are there open positions for programmers?', 'hiring', 'meaning'],
  ['How much did the company earn after tax?', 'profit', 'meaning'],
  ['Why do clients leave us?', 'churn', 'meaning'],
  ['Did we get faster at answering clients?', 'support', 'meaning'],
  ['When can we end the agreement with the battery vendor?', 'supplier', 'meaning'],
  ['What happens if the goods arrive too late?', 'penalty', 'meaning'],
  ['Who fixes the ceiling of the storage building?', 'lease', 'meaning'],
  ['Which protective equipment do workers have to wear?', 'safety', 'meaning'],
  ['How heavy is the accumulator?', 'battery', 'meaning'],
  ['May I hose down my bike?', 'cleaning', 'meaning'],
  ['How long do we keep CVs?', 'privacy', 'meaning'],
  ['Are the employees satisfied?', 'survey', 'meaning'],
  ['RE-2023-1187', 'invoice', 'exact'],
  ['E-047', 'error', 'exact'],
  ['Nordfeld GmbH', 'supplier', 'exact'],
  ['ET5-20310', 'recall', 'exact'],
  ['total sales 2022', 'revenue2022', 'exact'],
  ['total sales 2023', 'revenue2023', 'exact'],
  ['Porto', 'hiring', 'exact'],
  ['blue container', 'waste', 'exact'],
  ['E-Trail 500', 'recall', 'exact'],
  ['12,430.50 euros', 'invoice', 'exact'],
];
