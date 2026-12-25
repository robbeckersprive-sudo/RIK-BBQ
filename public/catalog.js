/* rookgoed. | Bedragen in eurocenten, porties in gram. */
(function(root){
  const menu = [
    ['brisket','Brisket',1695,250,'Runderborst met een donkere peperkorst en een diep rokerige smaak. In dikke plakken gesneden.', 'mac'],
    ['pork','Pulled Pork',1195,250,'Langzaam gegaard varkensvlees, met de hand geplukt. Zacht vanbinnen, kruidig aan de randjes.', 'mac'],
    ['beef','Pulled Beef',1395,250,'Grof geplukt rundvlees met stukjes donkere korst. Vol van smaak en lekker bij een lepel aardappelpuree.', 'mash'],
    ['chicken','Pulled Chicken',1095,250,'Malse plukjes kip met een milde rooksmaak en een vleugje paprika.', 'corn'],
    ['ribs','Spareribs',1995,500,'Een heel ribstuk met een glanzende laag zoete, kruidige BBQ-saus. Servetten erbij.', 'beans'],
    ['tomahawk','Tomahawk',5495,1000,'Een indrukwekkend stuk ribeye aan het lange bot. Om aan tafel in plakken te snijden en samen te delen.', 'corn'],
    ['mac','Mac & Cheese',695,200,'Macaroni in een romige kaassaus met een goudbruine bovenkant.'],
    ['mash','Mashed Potatoes',495,200,'Zijdezachte aardappelpuree met boter. Lekker met het braadvocht van de brisket.'],
    ['corn','Corn',450,180,'Gegrilde maïs met donkere grillstrepen en een zoete, frisse beet.'],
    ['beans','Baked Beans',550,200,'Zacht gegaarde bonen in een volle, lichtzoete BBQ-saus.']
  ];
  const products=menu.map(([id,name,price,weight,description,pair])=>({
    id,name,price,weight,description,pair,category:pair?'meat':'side',
    group:({brisket:'meat',tomahawk:'meat',ribs:'ribs'})[id] || (pair?'pulled':'side'),
    stock:25, image:'assets/'+id+'.webp',
    portrait:'assets/'+id+'-m.webp',bowl:'assets/bowl-'+id+'.webp',
    allergens:'Heb je een allergie? Vraag vóór je bestelt de ingrediënten en allergenen van dit gerecht op bij onze keuken.',
    heat:'', minutes:null, utensils:null
  }));
  const euro=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
  const data={products,money:cents=>euro.format(cents/100)};
  if(typeof module!=='undefined'&&module.exports) module.exports=data;
  else root.VP=data;
})(globalThis);

