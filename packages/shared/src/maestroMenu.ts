import type { Product } from './types';

/**
 * Initial menu of مايسترو بيتزا, imported from the cashier project (data/products.json + catalog_seed.json).
 * Prices in SYP. Images live in packages/shared/public/menu. Everything stays editable from the restaurant/admin apps.
 * `salePrice` on a size = current offer price (cashier "price_offer" for stuffed / family sizes).
 */
const raw = [
 {
  "id": "prod_maestro_PZ01",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا مارغيتا",
  "image": "menu/PZ01.jpg",
  "description": "بيتزا مارغيتا. عند طلب 3 بيتزا وسط أو أكثر يصبح سعر الواحدة 35,000 ل.س.",
  "ingredients": "موتزريلا قشقوان",
  "price": 40000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ01",
    "name": "وسط",
    "price": 40000,
    "salePrice": null
   },
   {
    "id": "sz_PZ02",
    "name": "وسط محشي أطراف",
    "price": 50000,
    "salePrice": 45000
   },
   {
    "id": "sz_PZ03",
    "name": "عائلي محشي أطراف",
    "price": 75000,
    "salePrice": 60000
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 0
 },
 {
  "id": "prod_maestro_PZ04",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا خضار",
  "image": "menu/PZ04.jpg",
  "description": "بيتزا خضار. عند طلب 3 بيتزا وسط أو أكثر يصبح سعر الواحدة 35,000 ل.س.",
  "ingredients": "موتزريلا قشقوان، فطر، زيتون، ذرة، بندورة وفليفلة",
  "price": 40000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ04",
    "name": "وسط",
    "price": 40000,
    "salePrice": null
   },
   {
    "id": "sz_PZ05",
    "name": "وسط محشي أطراف",
    "price": 50000,
    "salePrice": 45000
   },
   {
    "id": "sz_PZ06",
    "name": "عائلي محشي أطراف",
    "price": 75000,
    "salePrice": 60000
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 1
 },
 {
  "id": "prod_maestro_PZ07",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا فصول أربعة",
  "image": "menu/PZ07.jpg",
  "description": "بيتزا فصول أربعة.",
  "ingredients": "موتزريلا قشقوان، فطر، زيتون، ذرة، بندورة وفليفلة",
  "price": 40000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ07",
    "name": "وسط",
    "price": 40000,
    "salePrice": null
   },
   {
    "id": "sz_PZ08",
    "name": "وسط محشي أطراف",
    "price": 50000,
    "salePrice": null
   },
   {
    "id": "sz_PZ09",
    "name": "عائلي محشي أطراف",
    "price": 75000,
    "salePrice": null
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 2
 },
 {
  "id": "prod_maestro_PZ10",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا أجبان إكسترا",
  "image": "menu/PZ10.jpg",
  "description": "بيتزا أجبان إكسترا. عند طلب 3 بيتزا وسط أو أكثر يصبح سعر الواحدة 35,000 ل.س.",
  "ingredients": "موتزريلا قشقوان، جبنة عكاوي",
  "price": 45000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ10",
    "name": "وسط",
    "price": 45000,
    "salePrice": null
   },
   {
    "id": "sz_PZ11",
    "name": "وسط محشي أطراف",
    "price": 55000,
    "salePrice": 45000
   },
   {
    "id": "sz_PZ12",
    "name": "عائلي محشي أطراف",
    "price": 75000,
    "salePrice": 60000
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 3
 },
 {
  "id": "prod_maestro_PZ13",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا دجاج",
  "image": "menu/PZ13.jpg",
  "description": "بيتزا دجاج.",
  "ingredients": "موتزريلا قشقوان، دجاج مطبوخ",
  "price": 60000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ13",
    "name": "وسط محشي أطراف",
    "price": 60000,
    "salePrice": null
   },
   {
    "id": "sz_PZ14",
    "name": "عائلي محشي أطراف",
    "price": 80000,
    "salePrice": null
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 4
 },
 {
  "id": "prod_maestro_PZ15",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا بيبروني",
  "image": "menu/PZ15.jpg",
  "description": "بيتزا بيبروني.",
  "ingredients": "موتزريلا قشقوان، بيبروني",
  "price": 65000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ15",
    "name": "وسط محشي أطراف",
    "price": 65000,
    "salePrice": null
   },
   {
    "id": "sz_PZ16",
    "name": "عائلي محشي أطراف",
    "price": 85000,
    "salePrice": null
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 5
 },
 {
  "id": "prod_maestro_PZ17",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_0",
  "name": "بيتزا لحم",
  "image": "menu/PZ17.jpg",
  "description": "بيتزا لحم.",
  "ingredients": "موتزريلا قشقوان، خلطة لحم",
  "price": 50000,
  "discountPrice": null,
  "sizes": [
   {
    "id": "sz_PZ17",
    "name": "وسط",
    "price": 50000,
    "salePrice": null
   },
   {
    "id": "sz_PZ18",
    "name": "عائلي",
    "price": 80000,
    "salePrice": null
   }
  ],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 6
 },
 {
  "id": "prod_maestro_DR01",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "بيبسي تنك",
  "image": "menu/DR01.jpg",
  "description": "",
  "ingredients": "",
  "price": 8000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 7
 },
 {
  "id": "prod_maestro_DR02",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "سفن أب تنك",
  "image": "menu/DR02.jpg",
  "description": "",
  "ingredients": "",
  "price": 8000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 8
 },
 {
  "id": "prod_maestro_DR03",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "مندرين فينيتو تنك",
  "image": "menu/DR03.jpg",
  "description": "",
  "ingredients": "",
  "price": 8000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 9
 },
 {
  "id": "prod_maestro_DR04",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "ميرندا برتقال تنك",
  "image": "menu/DR04.jpg",
  "description": "",
  "ingredients": "",
  "price": 8000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 10
 },
 {
  "id": "prod_maestro_DR05",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "ميرندا تفاح تنك",
  "image": "menu/DR05.jpg",
  "description": "",
  "ingredients": "",
  "price": 8000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 11
 },
 {
  "id": "prod_maestro_DR06",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "بيبسي 2 لتر",
  "image": "menu/DR06.jpg",
  "description": "",
  "ingredients": "",
  "price": 25000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 12
 },
 {
  "id": "prod_maestro_DR07",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "سفن أب 2 لتر",
  "image": "menu/DR07.jpg",
  "description": "",
  "ingredients": "",
  "price": 25000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 13
 },
 {
  "id": "prod_maestro_DR08",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "مندرين فينيتو 2 لتر",
  "image": "menu/DR08.jpg",
  "description": "",
  "ingredients": "",
  "price": 25000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 14
 },
 {
  "id": "prod_maestro_DR09",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "ميرندا برتقال 2 لتر",
  "image": "menu/DR09.jpg",
  "description": "",
  "ingredients": "",
  "price": 25000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 15
 },
 {
  "id": "prod_maestro_DR10",
  "restaurantId": "rest_maestro",
  "categoryId": "cat_maestro_3",
  "name": "ميرندا تفاح 2 لتر",
  "image": "menu/DR10.jpg",
  "description": "",
  "ingredients": "",
  "price": 25000,
  "discountPrice": null,
  "sizes": [],
  "optionGroups": [],
  "stock": null,
  "available": true,
  "hidden": false,
  "order": 16
 }
];

const url = (p: string) => (p ? import.meta.env.BASE_URL + p : '');
export const MAESTRO_PRODUCTS: Product[] = (raw as unknown as Product[]).map((p) => ({ ...p, image: url(p.image) }));
