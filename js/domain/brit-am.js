/* Chính tả Anh → Mỹ trích từ openai/whisper, whisper/normalizers/english.json (đã lọc bớt).
   Nguồn: https://github.com/openai/whisper/blob/main/whisper/normalizers/english.json

   MIT License

   Copyright (c) 2022 OpenAI

   Permission is hereby granted, free of charge, to any person obtaining a copy
   of this software and associated documentation files (the "Software"), to deal
   in the Software without restriction, including without limitation the rights
   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   copies of the Software, and to permit persons to whom the Software is
   furnished to do so, subject to the following conditions:

   The above copyright notice and this permission notice shall be included in all
   copies or substantial portions of the Software.

   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   SOFTWARE. */
(function (TA) {
  'use strict';
  const RAW = `
    acclimatisation>acclimatization acclimatise>acclimatize acclimatised>acclimatized acclimatises>acclimatizes acclimatising>acclimatizing accoutrements>accouterments aeon>eon aeons>eons
    aerogramme>aerogram aerogrammes>aerograms aesthete>esthete aesthetes>esthetes aesthetic>esthetic aesthetically>esthetically aesthetics>esthetics aetiology>etiology
    aggrandisement>aggrandizement agonisingly>agonizingly almanack>almanac almanacks>almanacs amortisable>amortizable amortisation>amortization amortisations>amortizations amortise>amortize
    amortised>amortized amortises>amortizes amortising>amortizing amphitheatre>amphitheater amphitheatres>amphitheaters anaemia>anemia anaemic>anemic anaesthesia>anesthesia
    anaesthetics>anesthetics anaesthetise>anesthetize anaesthetised>anesthetized anaesthetises>anesthetizes anaesthetising>anesthetizing anaesthetist>anesthetist anaesthetists>anesthetists anaesthetize>anesthetize
    anaesthetized>anesthetized anaesthetizes>anesthetizes anaesthetizing>anesthetizing anglicise>anglicize anglicised>anglicized anglicises>anglicizes anglicising>anglicizing annualised>annualized
    appal>appall appals>appalls appetiser>appetizer appetisers>appetizers appetising>appetizing appetisingly>appetizingly arbour>arbor arbours>arbors
    archeological>archaeological archaeologically>archeologically archaeologist>archeologist archaeologists>archeologists archaeology>archeology armourer>armorer armourers>armorers armouries>armories
    armoury>armory backpedalled>backpedaled backpedalling>backpedaling bannister>banister bannisters>banisters baptise>baptize baptised>baptized baptises>baptizes
    baptising>baptizing bastardise>bastardize bastardised>bastardized bastardises>bastardizes bastardising>bastardizing battleax>battleaxe baulk>balk baulked>balked
    baulking>balking baulks>balks bedevilled>bedeviled bedevilling>bedeviling behaviourism>behaviorism behaviourist>behaviorist behaviourists>behaviorists behoved>behooved
    behoves>behooves bejewelled>bejeweled belabour>belabor belaboured>belabored belabouring>belaboring belabours>belabors bevelled>beveled biassed>biased
    biassing>biasing bingeing>binging bougainvillaea>bougainvillea bougainvillaeas>bougainvilleas bowdlerise>bowdlerize bowdlerised>bowdlerized bowdlerises>bowdlerizes bowdlerising>bowdlerizing
    breathalysers>breathalyzers busses>buses bussing>busing caesarean>cesarean caesareans>cesareans calibres>calibers calliper>caliper callipers>calipers
    callisthenics>calisthenics canalise>canalize canalised>canalized canalises>canalizes canalising>canalizing cancelation>cancellation cancelations>cancellations cannibalise>cannibalize
    cannibalised>cannibalized cannibalises>cannibalizes cannibalising>cannibalizing caramelise>caramelize caramelised>caramelized caramelises>caramelizes caramelising>caramelizing carbonise>carbonize
    carbonised>carbonized carbonises>carbonizes carbonising>carbonizing carolled>caroled carolling>caroling cauterise>cauterize cauterised>cauterized cauterises>cauterizes
    cauterising>cauterizing cavilled>caviled cavilling>caviling centigramme>centigram centigrammes>centigrams centilitre>centiliter centilitres>centiliters centrefold>centerfold
    centrefolds>centerfolds centrepiece>centerpiece centrepieces>centerpieces chequebooks>checkbooks chequered>checkered chimaera>chimera chimaeras>chimeras chiselled>chiseled
    chiselling>chiseling circularise>circularize circularised>circularized circularises>circularizes circularising>circularizing clamoured>clamored clamouring>clamoring clamours>clamors
    clangour>clangor clarinettist>clarinetist clarinettists>clarinetists collectivise>collectivize collectivised>collectivized collectivises>collectivizes collectivising>collectivizing colourant>colorant
    colourants>colorants coloureds>coloreds colourize>colorize colourized>colorized colourizes>colorizes colourizing>colorizing connexion>connection connexions>connections
    cosies>cozies cosiest>coziest cosily>cozily cosiness>coziness councillor>councilor councillors>councilors crenelated>crenellated criminalise>criminalize
    criminalised>criminalized criminalises>criminalizes criminalising>criminalizing crueller>crueler cruellest>cruelest cudgelled>cudgeled cudgelling>cudgeling cyphers>ciphers
    decriminalisation>decriminalization decriminalise>decriminalize decriminalised>decriminalized decriminalises>decriminalizes decriminalising>decriminalizing defenceless>defenseless dehumanisation>dehumanization dehumanise>dehumanize
    dehumanised>dehumanized dehumanises>dehumanizes dehumanising>dehumanizing demilitarisation>demilitarization demilitarise>demilitarize demilitarised>demilitarized demilitarises>demilitarizes demilitarising>demilitarizing
    demobilisation>demobilization demobilise>demobilize demobilised>demobilized demobilises>demobilizes demobilising>demobilizing democratisation>democratization democratise>democratize democratised>democratized
    democratises>democratizes democratising>democratizing denationalisation>denationalization denationalise>denationalize denationalised>denationalized denationalises>denationalizes denationalising>denationalizing depersonalise>depersonalize
    depersonalised>depersonalized depersonalises>depersonalizes depersonalising>depersonalizing deputise>deputize deputised>deputized deputises>deputizes deputising>deputizing desensitisation>desensitization
    desensitise>desensitize desensitised>desensitized desensitises>desensitizes desensitising>desensitizing diarrhoea>diarrhea disc>disk discolour>discolor discoloured>discolored
    discolouring>discoloring discolours>discolors discs>disks disembowelled>disemboweled disembowelling>disemboweling disfavour>disfavor dishevelled>disheveled dishonour>dishonor
    dishonourable>dishonorable dishonourably>dishonorably dishonoured>dishonored dishonouring>dishonoring dishonours>dishonors disorganisation>disorganization disorganised>disorganized distils>distills
    draughtboard>draftboard draughtboards>draftboards draughtier>draftier draughtiest>draftiest draughtsmanship>draftsmanship draughtsmen>draftsmen draughtswoman>draftswoman draughtswomen>draftswomen
    draughty>drafty drivelled>driveled drivelling>driveling duelled>dueled duelling>dueling edoema>edema editorialise>editorialize editorialised>editorialized
    editorialises>editorializes editorialising>editorializing empathise>empathize empathised>empathized empathises>empathizes empathising>empathizing enamelled>enameled enamelling>enameling
    enamoured>enamored encyclopaedias>encyclopedias encyclopaedic>encyclopedic endeavouring>endeavoring enthral>enthrall enthrals>enthralls epaulette>epaulet epaulettes>epaulets
    epicentre>epicenter epicentres>epicenters epilogue>epilog epilogues>epilogs epitomise>epitomize epitomised>epitomized epitomises>epitomizes epitomising>epitomizing
    exorcise>exorcize exorcised>exorcized exorcises>exorcizes exorcising>exorcizing extemporisation>extemporization extemporise>extemporize extemporised>extemporized extemporises>extemporizes
    extemporising>extemporizing factorise>factorize factorised>factorized factorises>factorizes factorising>factorizing faecal>fecal faeces>feces favouritism>favoritism
    feminise>feminize feminised>feminized feminises>feminizes feminising>feminizing fibreglass>fiberglass fictionalisation>fictionalization fictionalisations>fictionalizations fictionalise>fictionalize
    fictionalised>fictionalized fictionalises>fictionalizes fictionalising>fictionalizing fillet>filet filleted>fileted filleting>fileting fillets>filets flautist>flutist
    flautists>flutists flavourings>flavorings flavourless>flavorless flavoursome>flavorsome foetal>fetal foetid>fetid foetus>fetus foetuses>fetuses
    formalisation>formalization formalise>formalize formalised>formalized formalises>formalizes formalising>formalizing fossilisation>fossilization fossilise>fossilize fossilised>fossilized
    fossilises>fossilizes fossilising>fossilizing funnelled>funneled funnelling>funneling gambolled>gamboled gambolling>gamboling gaolbird>jailbird gaolbirds>jailbirds
    gaolbreak>jailbreak gaolbreaks>jailbreaks gaoled>jailed gaolers>jailers gaoling>jailing gaols>jails gasses>gases ghettoise>ghettoize
    ghettoised>ghettoized ghettoises>ghettoizes ghettoising>ghettoizing gipsies>gypsies glamorise>glamorize glamorised>glamorized glamorises>glamorizes glamorising>glamorizing
    glamor>glamour glueing>gluing goitre>goiter goitres>goiters gonorrhoea>gonorrhea gravelled>graveled greyed>grayed greying>graying
    greyness>grayness greys>grays grovelled>groveled grovelling>groveling gruelling>grueling gruellingly>gruelingly gryphon>griffin gryphons>griffins
    gynaecological>gynecological gynaecologist>gynecologist gynaecologists>gynecologists gynaecology>gynecology haematological>hematological haematologist>hematologist haematologists>hematologists haematology>hematology
    haemoglobin>hemoglobin haemophilia>hemophilia haemophiliac>hemophiliac haemophiliacs>hemophiliacs haemorrhage>hemorrhage haemorrhaged>hemorrhaged haemorrhages>hemorrhages haemorrhaging>hemorrhaging
    haemorrhoids>hemorrhoids homoeopath>homeopath homoeopathic>homeopathic homoeopaths>homeopaths homoeopathy>homeopathy homogenise>homogenize homogenised>homogenized homogenises>homogenizes
    homogenising>homogenizing humanise>humanize humanised>humanized humanises>humanizes humanising>humanizing humouring>humoring hybridise>hybridize hybridised>hybridized
    hybridises>hybridizes hybridising>hybridizing hypothesise>hypothesize hypothesised>hypothesized hypothesises>hypothesizes hypothesising>hypothesizing idolise>idolize idolised>idolized
    idolises>idolizes idolising>idolizing immortalise>immortalize immortalised>immortalized immortalises>immortalizes immortalising>immortalizing impanelled>impaneled impanelling>impaneling
    imperilled>imperiled imperilling>imperiling individualise>individualize individualised>individualized individualises>individualizes individualising>individualizing industrialise>industrialize industrialised>industrialized
    industrialises>industrializes industrialising>industrializing inflexion>inflection inflexions>inflections initialled>initialed initialling>initialing instal>install instals>installs
    instils>instills intellectualise>intellectualize intellectualised>intellectualized intellectualises>intellectualizes intellectualising>intellectualizing ionisation>ionization ionise>ionize ionised>ionized
    ioniser>ionizer ionisers>ionizers ionises>ionizes ionising>ionizing jewelled>jeweled lacklustre>lackluster legitimise>legitimize legitimised>legitimized
    legitimises>legitimizes legitimising>legitimizing leukaemia>leukemia leveller>leveler levellers>levelers libelled>libeled libelling>libeling libellous>libelous
    liberalisation>liberalization liberalise>liberalize liberalised>liberalized liberalises>liberalizes liberalising>liberalizing licenced>licensed licencing>licensing louvre>louver
    louvred>louvered louvres>louvers magnetise>magnetize magnetised>magnetized magnetises>magnetizes magnetising>magnetizing manoeuvrability>maneuverability manoeuvrable>maneuverable
    manoeuvring>maneuvering manoeuvrings>maneuverings marshalled>marshaled marshalling>marshaling marvellously>marvelously materialisation>materialization materialise>materialize materialised>materialized
    materialises>materializes materialising>materializing mechanisation>mechanization mechanise>mechanize mechanised>mechanized mechanises>mechanizes mechanising>mechanizing micrometre>micrometer
    micrometres>micrometers milligramme>milligram milligrammes>milligrams millilitre>milliliter millilitres>milliliters minibusses>minibuses misbehaviour>misbehavior misdemeanour>misdemeanor
    misdemeanours>misdemeanors misspelt>misspelled mitres>miters modeller>modeler modellers>modelers monologue>monolog monologues>monologs moralise>moralize
    moralised>moralized moralises>moralizes moralising>moralizing motorised>motorized moulded>molded moulder>molder mouldered>moldered mouldering>moldering
    moulders>molders mouldier>moldier mouldiest>moldiest moulding>molding mouldings>moldings moulted>molted moulting>molting moults>molts
    moustached>mustached moustaches>mustaches moustachioed>mustachioed multicoloured>multicolored neighbourliness>neighborliness odourless>odorless oesophagus>esophagus oesophaguses>esophaguses
    oestrogen>estrogen organisational>organizational orthopaedics>orthopedics outmanoeuvre>outmaneuver outmanoeuvred>outmaneuvered outmanoeuvres>outmaneuvers outmanoeuvring>outmaneuvering overemphasise>overemphasize
    overemphasised>overemphasized overemphasises>overemphasizes overemphasising>overemphasizing paederast>pederast paederasts>pederasts paediatricians>pediatricians paediatrics>pediatrics paedophile>pedophile
    paedophiles>pedophiles paedophilia>pedophilia palaeolithic>paleolithic palaeontologist>paleontologist palaeontologists>paleontologists palaeontology>paleontology panellist>panelist panellists>panelists
    parcelled>parceled parcelling>parceling particularise>particularize particularised>particularized particularises>particularizes particularising>particularizing passivisation>passivization passivise>passivize
    passivised>passivized passivises>passivizes passivising>passivizing patronisingly>patronizingly pedalling>pedaling pedestrianisation>pedestrianization pedestrianise>pedestrianize pedestrianised>pedestrianized
    pedestrianises>pedestrianizes pedestrianising>pedestrianizing pencilled>penciled pencilling>penciling pharmacopoeia>pharmacopeia pharmacopoeias>pharmacopeias philosophise>philosophize philosophised>philosophized
    philosophises>philosophizes philosophising>philosophizing phoney>phony ploughed>plowed ploughing>plowing ploughman>plowman ploughmen>plowmen ploughshare>plowshare
    ploughshares>plowshares politicisation>politicization politicise>politicize politicised>politicized politicises>politicizes politicising>politicizing pouffe>pouf pouffes>poufs
    praesidium>presidium praesidiums>presidiums pretences>pretenses primaeval>primeval prologue>prolog prologues>prologs propagandise>propagandize propagandised>propagandized
    propagandises>propagandizes propagandising>propagandizing proselytise>proselytize proselytised>proselytized proselytiser>proselytizer proselytisers>proselytizers proselytises>proselytizes proselytising>proselytizing
    psychoanalyse>psychoanalyze psychoanalysed>psychoanalyzed psychoanalyses>psychoanalyzes psychoanalysing>psychoanalyzing pulverisation>pulverization pulverise>pulverize pulverised>pulverized pulverises>pulverizes
    pulverising>pulverizing pummelling>pummeled pzazz>pizzazz rancour>rancor ravelled>raveled ravelling>raveling realisable>realizable recognisable>recognizable
    recognisably>recognizably recognisance>recognizance reconnoitre>reconnoiter reconnoitred>reconnoitered reconnoitres>reconnoiters reconnoitring>reconnoitering refuelled>refueled refuelling>refueling
    remodelled>remodeled remodelling>remodeling remould>remold remoulded>remolded remoulding>remolding remoulds>remolds revelled>reveled reveller>reveler
    revellers>revelers revelling>reveling rhapsodise>rhapsodize rhapsodised>rhapsodized rhapsodises>rhapsodizes rhapsodising>rhapsodizing rigours>rigors ritualised>ritualized
    rivalling>rivaling sabres>sabers saltpetre>saltpeter saviours>saviors savouries>savories savouring>savoring savours>savors sceptically>skeptically
    sceptics>skeptics sceptre>scepter sceptres>scepters sensationalise>sensationalize sensationalised>sensationalized sensationalises>sensationalizes sensationalising>sensationalizing sentimentalise>sentimentalize
    sentimentalised>sentimentalized sentimentalises>sentimentalizes sentimentalising>sentimentalizing sepulchre>sepulcher sepulchres>sepulchers sermonise>sermonize sermonised>sermonized sermonises>sermonizes
    sermonising>sermonizing sheikh>sheik shovelling>shoveling shrivelled>shriveled shrivelling>shriveling signalise>signalize signalised>signalized signalises>signalizes
    signalising>signalizing smouldered>smoldered smouldering>smoldering smoulders>smolders snivelled>sniveled snivelling>sniveling snorkelled>snorkeled snorkelling>snorkeling
    snowplough>snowplow sodomise>sodomize sodomised>sodomized sodomises>sodomizes sodomising>sodomizing solemnise>solemnize solemnised>solemnized solemnises>solemnizes
    solemnising>solemnizing spectres>specters spiralled>spiraled spiralling>spiraling splendours>splendors squirrelled>squirreled squirrelling>squirreling stencilled>stenciled
    stencilling>stenciling succour>succor succoured>succored succouring>succoring succours>succors sulphate>sulfate sulphates>sulfates sulphide>sulfide
    sulphides>sulfides sulphurous>sulfurous swivelled>swiveled swivelling>swiveling synthesise>synthesize synthesised>synthesized synthesiser>synthesizer synthesisers>synthesizers
    synthesises>synthesizes synthesising>synthesizing syphon>siphon syphoned>siphoned syphoning>siphoning syphons>siphons tantalisingly>tantalizingly tasselled>tasseled
    technicolour>technicolor temporise>temporize temporised>temporized temporises>temporizes temporising>temporizing theatregoer>theatergoer theatregoers>theatergoers towelled>toweled
    towelling>toweling toxaemia>toxemia tranquillise>tranquilize tranquillised>tranquilized tranquillisers>tranquilizers tranquillises>tranquilizes tranquillising>tranquilizing tranquillity>tranquility
    tranquillize>tranquilize tranquillized>tranquilized tranquillizer>tranquilizer tranquillizers>tranquilizers tranquillizes>tranquilizes tranquillizing>tranquilizing transistorised>transistorized traumatise>traumatize
    traumatised>traumatized traumatises>traumatizes traumatising>traumatizing travelog>travelogue travelogs>travelogues trialled>trialed trialling>trialing tricolour>tricolor
    tricolours>tricolors tyrannise>tyrannize tyrannised>tyrannized tyrannises>tyrannizes tyrannising>tyrannizing unauthorised>unauthorized uncivilised>uncivilized underutilised>underutilized
    unequalled>unequaled unfavourably>unfavorably unorganised>unorganized unravelled>unraveled unravelling>unraveling unrecognisable>unrecognizable unrecognised>unrecognized unrivalled>unrivaled
    unsavoury>unsavory untrammelled>untrammeled utilisable>utilizable vaporisation>vaporization vaporise>vaporize vaporised>vaporized vaporises>vaporizes vaporising>vaporizing
    videodisc>videodisk videodiscs>videodisks vulcanised>vulcanized vulgarisation>vulgarization vulgarise>vulgarize vulgarised>vulgarized vulgarises>vulgarizes vulgarising>vulgarizing
    waggon>wagon waggons>wagons watercolour>watercolor watercolours>watercolors weaselled>weaseled weaselling>weaseling womanise>womanize womanised>womanized
    womaniser>womanizer womanisers>womanizers womanises>womanizes womanising>womanizing woollens>woolens woollies>woolies woolly>wooly worshipped>worshiped
    worshipping>worshiping worshipper>worshiper yodelled>yodeled yodelling>yodeling yoghourt>yogurt yoghourts>yogurts`;
  const MAP = {};
  for (const p of RAW.trim().split(/\s+/)) { const [b, a] = p.split('>'); MAP[b] = a; }
  TA.britAm = { MAP, SKIP: ['tonne', 'tonnes', 'gage', 'gaged', 'gages', 'gaging', 'groyne', 'groynes', 'philtre', 'philtres', 'pummelled', 'snowploughs', 'tranquilly', 'bevvy', 'bevvies', 'mhm', 'mmm', 'flyer / flier'] };
})(window.TA);
