/**
 * Fictional IFC4 sample model — four rooms on one storey.
 *
 * Hand-written, not exported from any authoring tool and not derived from any
 * real project. It exists so the module can be tried and tested without a model
 * at hand, and it is modelled in **millimetres** on purpose, because that is the
 * common case that silently breaks unit handling.
 *
 * It carries the gaps and the shapes real models have:
 *   - room 0.03 has no base quantities but does have an outline → measured
 *     from its own geometry, and the provenance says so;
 *   - room 0.04 has nothing at all                      → warnings, no measurement;
 *   - door T-01 is written once per bounded space        → both rooms are known;
 *   - window F-01/F-02 have one boundary and .EXTERNAL.  → one room, and complete;
 *   - the storey name comes from IfcBuildingStorey.Name  → tests the aggregation path;
 *   - T-01 gets its fire rating from its IfcDoorType       → tests the type merge;
 *   - T-02 carries its properties itself, and no type      → the other shape;
 *   - T-01's material comes from its type, T-02's directly → both wrappers;
 *   - the windows carry no material at all                 → „unklar", not „nein";
 *   - 0.01 is an L, 0.03 a rectangle profile, 0.04 has none → every shape the
 *     plan reader handles, and the one it has to refuse.
 */
export const DEMO_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('Beispiel_Buerohaus.ifc','2026-10-06T00:00:00',('learnbymaking'),('LV-Studio'),'LV-Studio bim 0.4.0','LV-Studio','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#3=IFCUNITASSIGNMENT((#1,#2));
#4=IFCPROJECT('0Yv4pMq1n9mQFGXx3bYsAa',$,'Beispielprojekt','Fiktives Modell',$,$,$,(#10),#3);
#10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,$,$);
#20=IFCBUILDING('1Yv4pMq1n9mQFGXx3bYsAb',$,'Beispielgebaeude',$,$,$,$,$,.ELEMENT.,$,$,$);
#30=IFCBUILDINGSTOREY('2Yv4pMq1n9mQFGXx3bYsAc',$,'EG','Erdgeschoss',$,$,$,$,.ELEMENT.,0.);

/* Placements. Each room sits relative to the storey, the storey relative to
   nothing, so the whole chain is walked when a footprint is read. */
#50=IFCCARTESIANPOINT((0.,0.,0.));
#51=IFCAXIS2PLACEMENT3D(#50,$,$);
#52=IFCLOCALPLACEMENT($,#51);

#60=IFCCARTESIANPOINT((0.,0.,0.));
#61=IFCAXIS2PLACEMENT3D(#60,$,$);
#62=IFCLOCALPLACEMENT(#52,#61);
#63=IFCCARTESIANPOINT((0.,4500.,0.));
#64=IFCAXIS2PLACEMENT3D(#63,$,$);
#65=IFCLOCALPLACEMENT(#52,#64);
#66=IFCCARTESIANPOINT((4600.,4500.,0.));
#67=IFCAXIS2PLACEMENT3D(#66,$,$);
#68=IFCLOCALPLACEMENT(#52,#67);

/* 0.01 Foyer: an L with a recessed entrance at the south-east corner. The
   shoelace formula gives 48,60 m2 — the same as the declared NetFloorArea,
   which is the reassuring case. The outline is written
   in the room's own coordinates and only the placement puts it in the world —
   which is how an authoring tool writes it, and what makes the placement
   chain worth walking. */
#500=IFCCARTESIANPOINT((0.,0.));
#501=IFCCARTESIANPOINT((8000.,0.));
#502=IFCCARTESIANPOINT((8000.,1350.));
#503=IFCCARTESIANPOINT((12000.,1350.));
#504=IFCCARTESIANPOINT((12000.,4500.));
#505=IFCCARTESIANPOINT((0.,4500.));
#506=IFCPOLYLINE((#500,#501,#502,#503,#504,#505,#500));
#507=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,'Foyer',#506);
#508=IFCDIRECTION((0.,0.,1.));
#509=IFCEXTRUDEDAREASOLID(#507,$,#508,3000.);
#510=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#509));
#511=IFCPRODUCTDEFINITIONSHAPE($,$,(#510));

/* 0.02 Buero: a plain rectangle, 4,60 x 4,00 = 18,40 m2. */
#520=IFCCARTESIANPOINT((0.,0.));
#521=IFCCARTESIANPOINT((4600.,0.));
#522=IFCCARTESIANPOINT((4600.,4000.));
#523=IFCCARTESIANPOINT((0.,4000.));
#524=IFCPOLYLINE((#520,#521,#522,#523,#520));
#525=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,'Buero',#524);
#526=IFCEXTRUDEDAREASOLID(#525,$,#508,2750.);
#527=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#526));
#528=IFCPRODUCTDEFINITIONSHAPE($,$,(#527));

/* 0.03 Lager: written as an IfcRectangleProfileDef, the other common shape —
   centred on its own position rather than cornered at it. 3,00 x 4,00 m, and
   the only room whose area exists nowhere but here. */
#540=IFCCARTESIANPOINT((1500.,2000.));
#541=IFCAXIS2PLACEMENT2D(#540,$);
#542=IFCRECTANGLEPROFILEDEF(.AREA.,'Lager',#541,3000.,4000.);
#543=IFCEXTRUDEDAREASOLID(#542,$,#508,2750.);
#544=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#543));
#545=IFCPRODUCTDEFINITIONSHAPE($,$,(#544));

/* The openings, placed where they sit in the plan. A door's own x axis runs
   along its width, so the mark is drawn at the real clear width. T-02 is
   turned by 90 degrees, which is what makes the rotation worth reading. */
#560=IFCCARTESIANPOINT((2300.,4500.,0.));
#561=IFCAXIS2PLACEMENT3D(#560,$,$);
#562=IFCLOCALPLACEMENT(#52,#561);
#563=IFCCARTESIANPOINT((4600.,6500.,0.));
#564=IFCDIRECTION((0.,1.,0.));
#565=IFCAXIS2PLACEMENT3D(#563,$,#564);
#566=IFCLOCALPLACEMENT(#52,#565);
#567=IFCCARTESIANPOINT((3000.,0.,0.));
#568=IFCAXIS2PLACEMENT3D(#567,$,$);
#569=IFCLOCALPLACEMENT(#52,#568);
#570=IFCCARTESIANPOINT((7000.,0.,0.));
#571=IFCAXIS2PLACEMENT3D(#570,$,$);
#572=IFCLOCALPLACEMENT(#52,#571);

#100=IFCSPACE('3Yv4pMq1n9mQFGXx3bYsA1',$,'0.01','Foyer',$,#62,#511,'Foyer',.ELEMENT.,.INTERNAL.,0.);
#101=IFCSPACE('3Yv4pMq1n9mQFGXx3bYsA2',$,'0.02','B\\X2\\00FC\\X0\\ro',$,#65,#528,'B\\X2\\00FC\\X0\\ro',.ELEMENT.,.INTERNAL.,0.);
#102=IFCSPACE('3Yv4pMq1n9mQFGXx3bYsA3',$,'0.03','Lager',$,#68,#545,'Lager',.ELEMENT.,.INTERNAL.,0.);
/* 0.04 has no quantities, no properties, no geometry and no boundaries — the
   room that genuinely cannot be measured, and must stay that way. */
#103=IFCSPACE('3Yv4pMq1n9mQFGXx3bYsA4',$,'0.04','Technik',$,$,$,'Technik',.ELEMENT.,.INTERNAL.,0.);

#40=IFCRELAGGREGATES('4Yv4pMq1n9mQFGXx3bYsAd',$,'Building Container',$,#20,(#30));
#41=IFCRELAGGREGATES('4Yv4pMq1n9mQFGXx3bYsAe',$,'Storey Container',$,#30,(#100,#101,#102,#103));

#200=IFCQUANTITYAREA('NetFloorArea','Netto-Bodenflaeche',$,48600000.,$);
#201=IFCQUANTITYLENGTH('GrossPerimeter','Umfang',$,29800.,$);
#202=IFCQUANTITYLENGTH('FinishCeilingHeight','Lichte Hoehe',$,3000.,$);
#203=IFCELEMENTQUANTITY('5Yv4pMq1n9mQFGXx3bYsA1',$,'Qto_SpaceBaseQuantities',$,$,(#200,#201,#202));
#204=IFCRELDEFINESBYPROPERTIES('6Yv4pMq1n9mQFGXx3bYsA1',$,$,$,(#100),#203);

#210=IFCQUANTITYAREA('NetFloorArea','Netto-Bodenflaeche',$,18400000.,$);
#211=IFCQUANTITYLENGTH('GrossPerimeter','Umfang',$,17600.,$);
#212=IFCQUANTITYLENGTH('FinishCeilingHeight','Lichte Hoehe',$,2750.,$);
#213=IFCELEMENTQUANTITY('5Yv4pMq1n9mQFGXx3bYsA2',$,'Qto_SpaceBaseQuantities',$,$,(#210,#211,#212));
#214=IFCRELDEFINESBYPROPERTIES('6Yv4pMq1n9mQFGXx3bYsA2',$,$,$,(#101),#213);

#300=IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL('Fliesen'),$);
#301=IFCPROPERTYSINGLEVALUE('WallCovering',$,IFCLABEL('Anstrich'),$);
#302=IFCPROPERTYSINGLEVALUE('CeilingCovering',$,IFCLABEL('Abhangdecke'),$);
#303=IFCPROPERTYSINGLEVALUE('SkirtingBoard',$,IFCLABEL('Fliesensockel'),$);
#304=IFCPROPERTYSET('7Yv4pMq1n9mQFGXx3bYsA1',$,'Pset_SpaceCoveringRequirements',$,(#300,#301,#302,#303));
#305=IFCRELDEFINESBYPROPERTIES('8Yv4pMq1n9mQFGXx3bYsA1',$,$,$,(#100),#304);

#310=IFCPROPERTYSINGLEVALUE('FloorCovering',$,IFCLABEL('Teppich'),$);
#311=IFCPROPERTYSINGLEVALUE('WallCovering',$,IFCLABEL('Anstrich'),$);
#312=IFCPROPERTYSINGLEVALUE('CeilingCovering',$,IFCLABEL('Abhangdecke'),$);
#313=IFCPROPERTYSINGLEVALUE('SkirtingBoard',$,IFCLABEL('Holz'),$);
#314=IFCPROPERTYSET('7Yv4pMq1n9mQFGXx3bYsA2',$,'Pset_SpaceCoveringRequirements',$,(#310,#311,#312,#313));
#315=IFCRELDEFINESBYPROPERTIES('8Yv4pMq1n9mQFGXx3bYsA2',$,$,$,(#101),#314);

#320=IFCPROPERTYSINGLEVALUE('Category',$,IFCLABEL('Verkehrsfl\\X2\\00E4\\X0\\che'),$);
#321=IFCPROPERTYSET('7Yv4pMq1n9mQFGXx3bYsA3',$,'Pset_SpaceCommon',$,(#320));
#322=IFCRELDEFINESBYPROPERTIES('8Yv4pMq1n9mQFGXx3bYsA3',$,$,$,(#100),#321);

#400=IFCDOOR('9Yv4pMq1n9mQFGXx3bYsA1',$,'T-01',$,'Holzt\\X2\\00FC\\X0\\r T30',#562,$,'T-01',2100.,1100.,.DOOR.,.SINGLE_SWING_LEFT.,$);
#401=IFCWINDOW('9Yv4pMq1n9mQFGXx3bYsA2',$,'F-01',$,'Holzfenster',#569,$,'F-01',2000.,1700.,.WINDOW.,.SINGLE_PANEL.,$);
#402=IFCWINDOW('9Yv4pMq1n9mQFGXx3bYsA3',$,'F-02',$,'Holzfenster',#572,$,'F-02',2000.,1700.,.WINDOW.,.SINGLE_PANEL.,$);
#403=IFCDOOR('9Yv4pMq1n9mQFGXx3bYsA4',$,'T-02',$,'Holzt\\X2\\00FC\\X0\\r',#566,$,'T-02',2100.,1010.,.DOOR.,.SINGLE_SWING_LEFT.,$);

/* Material reaches an element through one of several wrappers. T-01 gets it
   from its type as an IfcMaterialConstituentSet (leaf wood, frame steel),
   T-02 directly as a plain IfcMaterial. The windows get none at all — which
   is the case that must not silently read as „not wooden". */
#440=IFCMATERIAL('Holz',$,$);
#441=IFCMATERIAL('Stahl',$,$);
#442=IFCMATERIAL('Aluminium',$,$);
#443=IFCMATERIALCONSTITUENT('T\\X2\\00FC\\X0\\rblatt',$,#440,$,$);
#444=IFCMATERIALCONSTITUENT('Zarge',$,#441,$,$);
#445=IFCMATERIALCONSTITUENTSET('T30-1',$,(#443,#444));
#446=IFCRELASSOCIATESMATERIAL('DYv4pMq1n9mQFGXx3bYsA1',$,$,$,(#420),#445);
#447=IFCRELASSOCIATESMATERIAL('DYv4pMq1n9mQFGXx3bYsA2',$,$,$,(#403),#442);

/* Doors and windows sit in the storey, not in a room. A takeoff list reads
   the storey from here; the room comes from the space boundaries. */
#42=IFCRELCONTAINEDINSPATIALSTRUCTURE('4Yv4pMq1n9mQFGXx3bYsAf',$,'Storey Elements',$,(#400,#401,#402,#403),#30);

/* A door type with its own property set: Revit and ArchiCAD keep the fire
   rating on the type, not on each door, so a takeoff has to look there too. */
#420=IFCDOORTYPE('BYv4pMq1n9mQFGXx3bYsA1',$,'T30-1',$,$,$,$,$,$,.DOOR.,$,$);
#421=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('T30-RS'),$);
#422=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.F.),$);
#423=IFCPROPERTYSET('7Yv4pMq1n9mQFGXx3bYsA4',$,'Pset_DoorCommon',$,(#421,#422));
#424=IFCRELDEFINESBYPROPERTIES('8Yv4pMq1n9mQFGXx3bYsA4',$,$,$,(#420),#423);
#425=IFCRELDEFINESBYTYPE('CYv4pMq1n9mQFGXx3bYsA1',$,$,$,(#400),#420);

/* T-02 is defined by no type and carries its own properties instead. The
   takeoff has to merge both shapes into one column. */
#430=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('ohne'),$);
#431=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.F.),$);
#432=IFCPROPERTYSINGLEVALUE('OperationType',$,IFCLABEL('Drehfl\\X2\\00FC\\X0\\gel'),$);
#433=IFCPROPERTYSET('7Yv4pMq1n9mQFGXx3bYsA5',$,'Pset_DoorCommon',$,(#430,#431,#432));
#434=IFCRELDEFINESBYPROPERTIES('8Yv4pMq1n9mQFGXx3bYsA5',$,$,$,(#403),#433);

#410=IFCRELSPACEBOUNDARY('AYv4pMq1n9mQFGXx3bYsA1',$,$,$,#100,#400,$,.PHYSICAL.,.INTERNAL.);
#411=IFCRELSPACEBOUNDARY('AYv4pMq1n9mQFGXx3bYsA2',$,$,$,#100,#401,$,.PHYSICAL.,.EXTERNAL.);
#412=IFCRELSPACEBOUNDARY('AYv4pMq1n9mQFGXx3bYsA3',$,$,$,#100,#402,$,.PHYSICAL.,.EXTERNAL.);
#413=IFCRELSPACEBOUNDARY('AYv4pMq1n9mQFGXx3bYsA4',$,$,$,#101,#403,$,.PHYSICAL.,.INTERNAL.);
/* The other side of each internal door. A real export writes one boundary
   per space, so an internal door appears twice — which is exactly what
   says which two rooms it connects. */
#414=IFCRELSPACEBOUNDARY('AYv4pMq1n9mQFGXx3bYsA5',$,$,$,#101,#400,$,.PHYSICAL.,.INTERNAL.);
#415=IFCRELSPACEBOUNDARY('AYv4pMq1n9mQFGXx3bYsA6',$,$,$,#102,#403,$,.PHYSICAL.,.INTERNAL.);
ENDSEC;
END-ISO-10303-21;
`;

export const DEMO_IFC_FILE = 'Beispiel_Buerohaus.ifc';
