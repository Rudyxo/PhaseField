import { DAY, dayStart, istDate, type Rep, type Store, type Product, type Visit, orderTotal } from './model'

const id = (prefix: string, n: number) => prefix + '_' + String(n).padStart(2, '0')
export const reps: Rep[] = ['Aarav Sharma', 'Diya Saini', 'Kabir Jain', 'Nisha Verma', 'Rohan Singh']
  .map((name, i) => ({ id: id('REP', i + 1), name }))

// Fictional trade ledger. Balances are for earlier invoices, not today's bookings.
const outlets: [string, string, string, number, number, number][] = [
  ['Shree Balaji Mart','Chitrakoot','Vikram Soni',6400,26.8992,75.7332],
  ['Pink City Kirana','Vaishali Nagar','Neha Bansal',0,26.9101,75.7451],
  ['Gupta General Store','Vaishali Nagar','Manish Gupta',18000,26.9126,75.7383],
  ['Anmol Supermart','Gandhi Path','Isha Daga',7200,26.9058,75.7289],
  ['Gupta General Store','Mansarovar','Karan Gupta',9200,26.8556,75.7625],
  ['Vinayak Provisions','Mansarovar','Prem Jangid',0,26.8623,75.7539],
  ['Khandelwal Traders','Sanganer','Hetal Chawla',22000,26.8274,75.7893],
  ['Mahima Daily Needs','Mansarovar','Jaideep Rao',5300,26.8486,75.7626],
  ['Mehta Kirana','Raja Park','Girish Mehta',12500,26.8931,75.8282],
  ['Adarsh Fresh Mart','Adarsh Nagar','Maya Shah',0,26.9012,75.8303],
  ['Bharat Departmental','Raja Park','Lalit Purohit',15200,26.8913,75.8332],
  ['Jain Food Corner','Tilak Nagar','Sejal Jain',3100,26.8867,75.8194],
  ['Sharma Mini Mart','Malviya Nagar','Ajay Sharma',8700,26.8564,75.8095],
  ['Tulsi Grocers','Jagatpura','Puja Lal',0,26.8312,75.8448],
  ['Krishna Bhandar','Malviya Nagar','Aarti Bhatt',4700,26.8515,75.8166],
  ['Prakash Stores','Durgapura','Anil Garg',24500,26.8525,75.7864],
  ['Goyal Provision Store','Bani Park','Dev Goyal',6600,26.9315,75.7892],
  ['Sunrise Bazaar','Civil Lines','Ruchi Mathur',0,26.9058,75.7777],
  ['Raj Laxmi Mart','Bani Park','Ritesh Joshi',11200,26.9302,75.7924],
  ['Asha General Store','C-Scheme','Asha Yadav',8000,26.9093,75.7985]
]
export const stores: Store[] = outlets.map(([name,area,contact,due,lat,lng],i) => ({
  id: id('SHOP',i+1), rep: reps[Math.floor(i/4)].id, name, area, contact, due, lat, lng,
  phone: 'DEMO-' + String(i+1).padStart(3,'0')
}))

// INR per carton. Retail pack labels are for identification, never used as prices.
const catalog: [string,string,string,number][] = [
  ['Parle-G','₹10 pack','Biscuits',960], ['Monaco','₹10 pack','Biscuits',840],
  ['KrackJack','₹10 pack','Biscuits',880], ['Hide & Seek','₹30 pack','Biscuits',1230],
  ['Good Day Cashew','₹10 pack','Biscuits',910], ['Marie Gold','₹20 pack','Biscuits',1180],
  ['Bourbon','₹30 pack','Biscuits',1280], ['Oreo Vanilla','₹10 pack','Biscuits',865],
  ['Parle-G','₹5 pack','Biscuits',720], ['Monaco','₹20 pack','Biscuits',1090],
  ['Aloo Bhujia','150 g','Snacks',1450], ['Bikaneri Bhujia','200 g','Snacks',1640],
  ['Khatta Meetha','180 g','Snacks',1320], ['Lay’s Classic','₹10 pack','Snacks',670],
  ['Kurkure Masala Munch','₹10 pack','Snacks',660], ['Uncle Chipps','₹20 pack','Snacks',820],
  ['Frooti','200 ml','Beverages',690], ['Maaza','600 ml','Beverages',720],
  ['Thums Up','250 ml','Beverages',455], ['Limca','750 ml','Beverages',770],
  ['Real Mixed Fruit','1 L','Beverages',1260], ['Bisleri','1 L','Beverages',210],
  ['Tata Tea Gold','250 g','Pantry',2890], ['Red Label','100 g','Pantry',2080],
  ['Maggi Masala','70 g','Pantry',1150], ['Yippee Magic Masala','60 g','Pantry',1020],
  ['Tata Salt','1 kg','Pantry',565], ['Kissan Jam','200 g','Pantry',1810],
  ['Dairy Milk','₹10 bar','Confectionery',900], ['Munch','₹5 bar','Confectionery',780]
]
export const products: Product[] = catalog.map(([name,pack,category,price],i) => ({
  id: id('SKU',i+1), name, pack, category, price
}))

export function demoVisits(now: number): Visit[] {
  const start = dayStart(istDate(now))
  const visits: Visit[] = []
  const conversations = [
    ['Confirmed a refill for the front counter.', 'Check shelf placement on the next round.'],
    ['Owner requested the usual weekly order.', 'Confirm the delivery window.'],
    ['Reviewed the fast-moving packs with the buyer.', 'Check stock after the weekend.'],
    ['Booked a top-up ahead of the weekend.', 'Share dispatch details.'],
    ['Buyer selected smaller packs for the counter.', 'Bring the new price list.'],
    ['Added a refill to the next delivery.', 'Confirm the carton count on arrival.']
  ]
  // Two calls per outlet. The first rotation predates every second call.
  for (const round of [0,1]) {
    stores.forEach((shop,i) => {
      const lane = i % 4, owner = Math.floor(i/4)
      const today = round === 1 && lane < [2,3,2,1,2][owner]
      const daysAgo = round === 0 ? 5 + (i % 4) : today ? 0 : 1 + (i % 3)
      const offset = (9*60 + owner*8 + lane*42) * 60000
      const at = today ? start + Math.min(offset, Math.floor((now-start)*(0.50+lane*.15+owner*.03)))
                       : start - daysAgo * DAY + offset
      const noOrder = (i + round*3) % 7 === 0
      const items = [(i*3+round*2)%30, (i*3+round*2+7)%30]
      const lines = noOrder ? [] : items.slice(0, i%3===0 ? 1 : 2).map((index,n) => ({
        sku: products[index].id, price: products[index].price, qty: 1 + ((i+round+n*2)%5)
      }))
      let [notes,next] = noOrder ? ['Stock is sufficient. No order placed.', 'Review remaining stock next visit.']
                                  : conversations[(i+round*3)%conversations.length]
      const commitment = round && [0,4,6,8,10,12,15,18].includes(i)
      const promised = commitment ? Math.min(shop.due, [4000,5000,7000][i%3]) : 0
      const deadline = promised ? istDate(start + ([10,15,18].includes(i) ? -1 : i%4 + 1)*DAY) : ''
      if (promised) next = 'Follow up on the promised UPI payment.'
      let alert = ''
      if (round && [1,8,16].includes(i)) alert = ['Britannia offering 5% extra margin','Competitor offering free display space','Rival distributor offering longer credit'][[1,8,16].indexOf(i)]
      if (round && [5,12,17].includes(i)) alert = ['Stock-out on Parle-G ₹10','Stock-out on Frooti 200 ml','Stock-out on Monaco ₹10'][[5,12,17].indexOf(i)]
      if (round && shop.id === 'SHOP_03') {
        notes = 'Owner asked to review the biscuit range on the next visit.'
        next = 'Discuss the outstanding balance and check Parle-G demand.'
      }
      visits.push({id:id('VISIT',visits.length+1),shop:shop.id,rep:shop.rep,at,
        notes,next,promised,deadline,alert,lines,total:orderTotal(lines)})
    })
  }
  return visits
}
