// @ts-nocheck
/**
 * Heed wake-word preprocessing — pure DSP, no ONNX / mic / DOM.
 *
 * Faithful TypeScript port of the Heed reference browser preprocessor
 * (`training/heed-reference/examples/inference_browser/preprocessing.js`
 * + `wakeword.js`, v0.1.4), which itself mirrors `heed/audio.py` and
 * `heed/gate.py`. Constants (filter SOS coefficients + steady-state `zi`,
 * torch Hann window, sparse mel filterbank) are copied verbatim from the
 * reference's auto-generated `filter-coeffs.js` — never recomputed here.
 *
 * Pipeline (16 kHz mono PCM, 1-s window):
 *   raw chunk -> causal biquad SOS cascade, state retained across chunks
 *     (8th-order Butterworth HPF @100 Hz, then notch @50 Hz, then @60 Hz,
 *     Direct Form II Transposed; each stage seeded `zi * x[0]` on its
 *     first chunk, matching scipy `sosfilt_zi * x[0]`)
 *   -> 16,000-sample filtered ring buffer (each sample filtered once)
 *   -> energy gate on the FILTERED window (RMS + voice-band fraction)
 *   -> STFT (n_fft 512, win 400 periodic Hann centred at offset 56,
 *     hop 160, center=True, pad_mode='reflect') -> power spectrum
 *   -> 40-bin triangular mel filterbank, 0-8000 Hz, HTK scale, no Slaney
 *     normalisation -> log(max(power, 1e-9)) (natural log)
 *   -> CMN: subtract per-bin mean across the 101 frames
 *   -> Float32Array[4040], bin-major, tensor shape [1, 40, 101].
 *
 * FRAME COUNT IS 101: `wake.json`'s `window_frames: 100` is wrong (the
 * repo is inconsistent); the ONNX input shape [1, 40, 101] governs.
 *
 * Deviations from the reference JS (deliberate, output-identical):
 * 1. `computeMel()` is INCREMENTAL, not recompute-from-scratch: STFT
 *    frames are cached by absolute stream centre sample and reused
 *    while they stay interior to the sliding 1 s window (only ~10 new
 *    frames + the 4 window-edge frames are recomputed per ~100 ms tick,
 *    vs 101 from scratch). The cache is keyed on the frame's absolute
 *    centre sample and only frames whose whole 512-sample span lies
 *    inside the already-ingested stream are cached, so a cached frame's
 *    samples are immutable — the mel output is identical to the
 *    from-scratch computation (verified against the pre-change code:
 *    max |diff| must stay < 1e-6, far under the TS↔Python cross-check
 *    bar of 2.356e-4). Peak normalisation is applied as a scale factor
 *    in the log domain (log(scale^2 * melPower)) instead of on the
 *    time-domain samples, which is the same value up to float rounding
 *    (FFT is linear). Edge frames (0, 1, 99, 100) are always recomputed
 *    because their reflect padding is window-relative, not stream
 *    content. The same single STFT pass also produces the mean power
 *    spectrum the D2 pre-gate needs — features are computed ONCE and
 *    shared, never twice (see `computeMelWithSpectrum()`).
 * 2. Peak normalisation to -3 dBFS IS applied (the reference JS omits it
 *    at inference because CMN makes uniform scaling a no-op). It is
 *    applied here as a scale factor inside the STFT so the chain matches
 *    Python `prepare_clip` exactly; under CMN the output is unchanged
 *    except at the log(1e-9) clamp floor. Guard: peak < 1e-6 -> unscaled.
 * 3. The energy gate uses the reference JS time-domain approximation
 *    (one-pole low-pass, aLp = 0.936, ~7 kHz) for the voice-band power
 *    fraction, NOT the Python FFT gate — same 0.15 threshold, same
 *    pass/fail semantics, far cheaper than an extra 16k FFT per tick.
 */

export const HEED_SAMPLE_RATE = 16000;
export const HEED_N_FFT = 512;
export const HEED_WIN_LENGTH = 400;
export const HEED_HOP = 160;
export const HEED_N_MELS = 40;
export const HEED_N_FRAMES = 101;
export const HEED_WINDOW_SAMPLES = 16000;
export const HEED_N_BINS = 257; // N_FFT / 2 + 1

export const HEED_DEFAULT_THRESHOLD = 0.75;
export const HEED_CONSECUTIVE_FRAMES = 2;
export const HEED_REFRACTORY_MS = 700;
export const HEED_EMA_ALPHA = 0.5; // display smoothing only — never a trigger gate
export const HEED_ENERGY_RMS_DBFS = -55;
export const HEED_VOICE_BAND_MIN_FRACTION = 0.15;
export const HEED_VOICE_BAND_LO_HZ = 100;
export const HEED_VOICE_BAND_HI_HZ = 7000;
export const HEED_PEAK_TARGET_DBFS = -3;
export const HEED_PEAK_TARGET_LINEAR = 10 ** (HEED_PEAK_TARGET_DBFS / 20); // ~0.70794578

export interface HeedFilterSection {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export interface HeedFilterStage {
  sections: HeedFilterSection[];
  /** Steady-state initial conditions, one [s1, s2] pair per section. */
  zi: Array<readonly [number, number]>;
}

/** SOS coefficients + zi, copied verbatim from filter-coeffs.js. */
export const HEED_FILTERS: {
  hpf_100: HeedFilterStage;
  notch_50: HeedFilterStage;
  notch_60: HeedFilterStage;
} = {"hpf_100":{"sections":[{"b0":0.9042459858119793,"b1":-1.8084919716239587,"b2":0.9042459858119793,"a1":-1.9243597360235134,"a2":0.9258444923331056},{"b0":1,"b1":-2,"b2":1,"a1":-1.935283933705594,"a2":0.9367771186738887},{"b0":1,"b1":-2,"b2":1,"a1":-1.9557989964479017,"a2":0.9573080099893462},{"b0":1,"b1":-2,"b2":1,"a1":-1.9832678076605255,"a2":0.9847980149995752}],"zi":[[-0.9042459858119207,0.9042459858119251],[0,0],[0,0],[0,0]]},"notch_50":{"sections":[{"b0":0.9996728578106041,"b1":-1.9989603227048798,"b2":0.9996728578106046,"a1":-1.9989603227048796,"a2":0.9993457156212082}],"zi":[[0.00032714218982763185,0.0003271421889648693]]},"notch_60":{"sections":[{"b0":0.9996074550501642,"b1":-1.9986599884535616,"b2":0.9996074550501639,"a1":-1.9986599884535616,"a2":0.999214910100328}],"zi":[[0.0003925449500836464,0.0003925449495881815]]}};

/** Exact torch.hann_window(400) (periodic), from filter-coeffs.js. */
export const HEED_HANN_WINDOW: readonly number[] = [0,0.0000616908073425293,0.0002467334270477295,0.0005550682544708252,0.000986635684967041,0.0015413463115692139,0.0022190213203430176,0.0030195116996765137,0.003942638635635376,0.004988163709640503,0.006155818700790405,0.007445335388183594,0.008856385946273804,0.010388582944869995,0.012041628360748291,0.013815045356750488,0.01570841670036316,0.01772129535675049,0.019853144884109497,0.022103488445281982,0.02447172999382019,0.026957333087921143,0.029559612274169922,0.03227800130844116,0.03511175513267517,0.03806024789810181,0.0411226749420166,0.044298380613327026,0.04758647084236145,0.05098623037338257,0.05449673533439636,0.058117181062698364,0.06184667348861694,0.0656842589378357,0.06962898373603821,0.07367992401123047,0.0778360664844513,0.08209633827209473,0.08645972609519958,0.09092515707015991,0.09549149870872498,0.10015767812728882,0.10492250323295593,0.1097848117351532,0.11474338173866272,0.11979702115058899,0.12494447827339172,0.13018447160720825,0.1355157196521759,0.14093685150146484,0.1464466154575348,0.15204361081123352,0.1577264666557312,0.16349375247955322,0.16934409737586975,0.1752760112285614,0.18128803372383118,0.18737870454788208,0.19354650378227234,0.1997898817062378,0.20610737800598145,0.21249738335609436,0.21895831823349,0.2254886031150818,0.23208662867546082,0.23875075578689575,0.24547931551933289,0.2522706985473633,0.25912320613861084,0.26603513956069946,0.27300477027893066,0.2800304591655731,0.2871103882789612,0.29424285888671875,0.30142611265182495,0.30865830183029175,0.31593772768974304,0.3232625722885132,0.3306310474872589,0.3380413055419922,0.34549152851104736,0.352979838848114,0.3605044484138489,0.3680635094642639,0.37565508484840393,0.38327735662460327,0.3909284174442291,0.39860638976097107,0.4063093662261963,0.41403549909591675,0.42178282141685486,0.4295494258403778,0.43733343482017517,0.44513291120529175,0.45294591784477234,0.46077051758766174,0.46860480308532715,0.4764467775821686,0.4842946231365204,0.492146372795105,0.5,0.5078536868095398,0.515705406665802,0.5235532522201538,0.5313953161239624,0.5392295718193054,0.5470541715621948,0.5548672080039978,0.562666654586792,0.5704506635665894,0.5782172679901123,0.5859646201133728,0.5936906933784485,0.6013936996459961,0.609071671962738,0.6167227625846863,0.6243450045585632,0.6319366097450256,0.6394955515861511,0.6470202207565308,0.6545085310935974,0.6619587540626526,0.6693689823150635,0.6767374277114868,0.6840623021125793,0.691341757774353,0.6985740065574646,0.7057572603225708,0.7128896713256836,0.719969630241394,0.7269952893257141,0.7339649796485901,0.7408769130706787,0.7477294206619263,0.7545207738876343,0.761249303817749,0.7679134607315063,0.774511456489563,0.7810417413711548,0.7875027060508728,0.7938927412033081,0.800210177898407,0.8064535856246948,0.8126214146614075,0.8187121152877808,0.8247240781784058,0.8306560516357422,0.8365063667297363,0.8422735929489136,0.8479564785957336,0.8535534143447876,0.8590631484985352,0.8644843101501465,0.8698155879974365,0.8750555515289307,0.8802030086517334,0.8852566480636597,0.8902152180671692,0.8950775265693665,0.899842381477356,0.9045084714889526,0.9090749025344849,0.9135403037071228,0.9179036617279053,0.9221639633178711,0.9263200759887695,0.9303710460662842,0.9343158006668091,0.9381533861160278,0.941882848739624,0.945503294467926,0.9490138292312622,0.9524135589599609,0.9557017087936401,0.9588773250579834,0.961939811706543,0.9648882746696472,0.9677220582962036,0.9704403877258301,0.9730427265167236,0.9755282998085022,0.9778965711593628,0.9801468849182129,0.9822787046432495,0.9842916131019592,0.9861849546432495,0.9879584312438965,0.9896113872528076,0.9911436438560486,0.9925546646118164,0.9938441514968872,0.9950118064880371,0.996057391166687,0.9969804883003235,0.997780978679657,0.9984586238861084,0.999013364315033,0.9994449615478516,0.9997532367706299,0.9999383091926575,1,0.9999383091926575,0.9997532367706299,0.9994449615478516,0.999013364315033,0.9984586238861084,0.997780978679657,0.9969804286956787,0.9960573315620422,0.9950118064880371,0.9938441514968872,0.9925546646118164,0.9911435842514038,0.9896113872528076,0.9879583716392517,0.9861849546432495,0.9842915534973145,0.9822787046432495,0.9801468253135681,0.9778964519500732,0.9755282402038574,0.9730426073074341,0.9704403877258301,0.9677219390869141,0.9648882150650024,0.9619396924972534,0.9588772654533386,0.9557015895843506,0.9524134397506714,0.9490137100219727,0.9455032348632812,0.9418827295303345,0.9381532669067383,0.9343156814575195,0.9303709268569946,0.9263200759887695,0.9221639633178711,0.9179036617279053,0.913540244102478,0.9090747833251953,0.9045084714889526,0.8998422622680664,0.8950774669647217,0.8902151584625244,0.8852565884590149,0.8802029490470886,0.8750554919242859,0.869815468788147,0.8644842505455017,0.8590630888938904,0.853553295135498,0.8479562997817993,0.842273473739624,0.836506187915802,0.8306558728218079,0.8247239589691162,0.8187118768692017,0.8126212358474731,0.8064534664154053,0.8002099990844727,0.793892502784729,0.7875025272369385,0.7810416221618652,0.7745113372802734,0.767913281917572,0.7612491846084595,0.7545205950737,0.7477291822433472,0.7408767342567444,0.7339648008346558,0.7269951105117798,0.7199694514274597,0.7128894925117493,0.7057570219039917,0.6985738277435303,0.6913415789604187,0.684062123298645,0.6767372488975525,0.6693688035011292,0.6619585752487183,0.6545083522796631,0.6470199823379517,0.6394953727722168,0.6319363117218018,0.6243447661399841,0.6167224645614624,0.6090714335441589,0.601393461227417,0.5936904549598694,0.5859643220901489,0.5782170295715332,0.5704504251480103,0.5626664161682129,0.5548669099807739,0.5470539331436157,0.5392293334007263,0.5313950181007385,0.5235530138015747,0.5157051682472229,0.507853627204895,0.5,0.4921463429927826,0.484294593334198,0.4764467477798462,0.46860471367836,0.4607704281806946,0.4529458284378052,0.4451328217983246,0.437333345413208,0.42954933643341064,0.4217827320098877,0.4140354096889496,0.4063093066215515,0.3986063003540039,0.39092832803726196,0.3832772672176361,0.37565499544143677,0.36806342005729675,0.3605043888092041,0.35297977924346924,0.3454914391040802,0.338041216135025,0.33063095808029175,0.3232625126838684,0.3159376382827759,0.3086581826210022,0.3014259934425354,0.2942427396774292,0.28711026906967163,0.2800303101539612,0.2730046510696411,0.2660350203514099,0.2591230869293213,0.25227057933807373,0.24547919631004333,0.2387506067752838,0.23208650946617126,0.22548848390579224,0.21895819902420044,0.2124972641468048,0.2061072587966919,0.19978976249694824,0.1935463547706604,0.18737855553627014,0.18128788471221924,0.17527586221694946,0.1693439483642578,0.16349363327026367,0.15772631764411926,0.15204349160194397,0.14644649624824524,0.1409367322921753,0.13551557064056396,0.1301843225955963,0.12494435906410217,0.11979690194129944,0.11474326252937317,0.10978469252586365,0.10492238402366638,0.10015755891799927,0.09549137949943542,0.09092503786087036,0.08645960688591003,0.08209621906280518,0.07783591747283936,0.07367980480194092,0.06962886452674866,0.06568413972854614,0.06184655427932739,0.0581170916557312,0.0544966459274292,0.05098611116409302,0.04758638143539429,0.044298261404037476,0.04112258553504944,0.038060128688812256,0.03511166572570801,0.03227788209915161,0.02955952286720276,0.02695724368095398,0.024471670389175415,0.02210339903831482,0.01985308527946472,0.017721205949783325,0.015708357095718384,0.0138150155544281,0.012041598558425903,0.010388582944869995,0.008856356143951416,0.007445335388183594,0.006155818700790405,0.004988163709640503,0.003942638635635376,0.0030195116996765137,0.0022190213203430176,0.0015413165092468262,0.000986635684967041,0.0005550682544708252,0.0002467334270477295,0.0000616908073425293];

/** Sparse mel filterbank for n_fft=512: per mel bin, [(fft_bin, weight), …]. */
export const HEED_MEL_FB_SPARSE: ReadonlyArray<ReadonlyArray<readonly [number, number]>> =
  [[[1,0.7042400240898132],[2,0.615870475769043]],[[2,0.38412949442863464],[3,0.9563773274421692],[4,0.3335978388786316]],[[3,0.0436226911842823],[4,0.6664021611213684],[5,0.7280572056770325],[6,0.14240315556526184]],[[5,0.27194279432296753],[6,0.8575968742370605],[7,0.5831725597381592],[8,0.032431092113256454]],[[7,0.41682741045951843],[8,0.9675689339637756],[9,0.5125870108604431]],[[9,0.4874129593372345],[10,0.9949936270713806],[11,0.5079571604728699],[12,0.020920688286423683]],[[10,0.005006392486393452],[11,0.4920428395271301],[12,0.9790793061256409],[13,0.56167072057724],[14,0.10366787016391754]],[[13,0.43832927942276],[14,0.8963321447372437],[15,0.6667878031730652],[16,0.2360876202583313]],[[15,0.3332121968269348],[16,0.7639123797416687],[17,0.8169887661933899],[18,0.4119635820388794],[19,0.006938429083675146]],[[17,0.1830112487077713],[18,0.5880364179611206],[19,0.9930615425109863],[20,0.6256443858146667],[21,0.24476401507854462]],[[20,0.37435558438301086],[21,0.7552359700202942],[22,0.8719977736473083],[23,0.5138222575187683],[24,0.15564683079719543]],[[22,0.12800225615501404],[23,0.4861777126789093],[24,0.844353199005127],[25,0.8095448613166809],[26,0.47272157669067383],[27,0.13589832186698914]],[[25,0.1904551386833191],[26,0.5272784233093262],[27,0.8641017079353333],[28,0.8110525608062744],[29,0.49430787563323975],[30,0.17756322026252747]],[[28,0.18894746899604797],[29,0.5056921243667603],[30,0.8224368095397949],[31,0.8691157102584839],[32,0.5712533593177795],[33,0.27339106798171997]],[[31,0.1308843046426773],[32,0.42874661087989807],[33,0.72660893201828],[34,0.9769875407218933],[35,0.6968812942504883],[36,0.41677507758140564],[37,0.136668860912323]],[[34,0.023012476041913033],[35,0.3031187057495117],[36,0.583224892616272],[37,0.863331139087677],[38,0.8651131987571716],[39,0.6017045378684998],[40,0.33829590678215027],[41,0.07488728314638138]],[[38,0.13488683104515076],[39,0.39829546213150024],[40,0.6617040634155273],[41,0.9251127243041992],[42,0.8227173089981079],[43,0.5750117301940918],[44,0.3273061513900757],[45,0.07960057258605957]],[[42,0.1772826910018921],[43,0.4249882698059082],[44,0.6726938486099243],[45,0.9203994274139404],[46,0.8419158458709717],[47,0.6089761853218079],[48,0.37603652477264404],[49,0.14309684932231903]],[[46,0.15808413922786713],[47,0.39102381467819214],[48,0.623963475227356],[49,0.8569031357765198],[50,0.9155130982398987],[51,0.6964598894119263],[52,0.47740671038627625],[53,0.2583535313606262],[54,0.03930036351084709]],[[50,0.08448692411184311],[51,0.30354011058807373],[52,0.5225932598114014],[53,0.7416464686393738],[54,0.9606996178627014],[55,0.8309625387191772],[56,0.6249673962593079],[57,0.41897231340408325],[58,0.21297721564769745],[59,0.006982107181102037]],[[55,0.16903749108314514],[56,0.37503260374069214],[57,0.5810276865959167],[58,0.7870227694511414],[59,0.9930179119110107],[60,0.8128508925437927],[61,0.619135856628418],[62,0.4254208505153656],[63,0.23170584440231323],[64,0.03799084201455116]],[[60,0.18714912235736847],[61,0.38086414337158203],[62,0.574579119682312],[63,0.7682941555976868],[64,0.9620091319084167],[65,0.8535586595535278],[66,0.6713911890983582],[67,0.4892236590385437],[68,0.30705615878105164],[69,0.12488863617181778]],[[65,0.14644132554531097],[66,0.32860884070396423],[67,0.5107763409614563],[68,0.6929438710212708],[69,0.8751113414764404],[70,0.9461358189582825],[71,0.7748281955718994],[72,0.6035206317901611],[73,0.43221303820610046],[74,0.2609054744243622],[75,0.08959788084030151]],[[70,0.053864192217588425],[71,0.2251717746257782],[72,0.39647936820983887],[73,0.5677869319915771],[74,0.7390945553779602],[75,0.9104021191596985],[76,0.9231611490249634],[77,0.7620654702186584],[78,0.6009698510169983],[79,0.43987420201301575],[80,0.2787785530090332],[81,0.11768288910388947]],[[76,0.07683885097503662],[77,0.23793449997901917],[78,0.3990301489830017],[79,0.5601258277893066],[80,0.7212214469909668],[81,0.8823171257972717],[82,0.9591751098632812],[83,0.8076825737953186],[84,0.656190037727356],[85,0.5046974420547485],[86,0.3532049059867859],[87,0.20171234011650085],[88,0.05021978169679642]],[[82,0.040824875235557556],[83,0.1923174411058426],[84,0.34380999207496643],[85,0.49530255794525146],[86,0.6467950940132141],[87,0.7982876896858215],[88,0.9497802257537842],[89,0.9047645330429077],[90,0.7623031735420227],[91,0.6198417544364929],[92,0.4773803651332855],[93,0.33491894602775574],[94,0.19245755672454834],[95,0.049996159970760345]],[[89,0.0952354446053505],[90,0.2376968413591385],[91,0.3801582455635071],[92,0.5226196646690369],[93,0.6650810241699219],[94,0.8075424432754517],[95,0.9500038623809814],[96,0.9130467176437378],[97,0.7790775895118713],[98,0.6451084613800049],[99,0.5111393332481384],[100,0.377170205116272],[101,0.24320106208324432],[102,0.10923194140195847]],[[96,0.0869532898068428],[97,0.22092242538928986],[98,0.3548915386199951],[99,0.4888606667518616],[100,0.622829794883728],[101,0.7567989230155945],[102,0.8907680511474609],[103,0.9767374992370605],[104,0.8507548570632935],[105,0.7247722148895264],[106,0.5987895727157593],[107,0.4728069305419922],[108,0.3468242883682251],[109,0.2208416610956192],[110,0.09485901892185211]],[[103,0.023262497037649155],[104,0.14924514293670654],[105,0.27522778511047363],[106,0.4012104272842407],[107,0.5271930694580078],[108,0.6531757116317749],[109,0.779158353805542],[110,0.9051409959793091],[111,0.9707317352294922],[112,0.8522592782974243],[113,0.7337868809700012],[114,0.6153144240379333],[115,0.4968419671058655],[116,0.3783695101737976],[117,0.2598970830440521],[118,0.14142462611198425],[119,0.022952185943722725]],[[111,0.02926824800670147],[112,0.1477406919002533],[113,0.26621314883232117],[114,0.38468557596206665],[115,0.5031580328941345],[116,0.6216304898262024],[117,0.7401029467582703],[118,0.8585753440856934],[119,0.9770478010177612],[120,0.910173773765564],[121,0.7987635135650635],[122,0.6873533129692078],[123,0.5759430527687073],[124,0.4645328223705292],[125,0.3531225621700287],[126,0.24171234667301178],[127,0.13030210137367249],[128,0.018891869112849236]],[[120,0.08982624113559723],[121,0.20123648643493652],[122,0.3126467168331146],[123,0.4240569472312927],[124,0.5354672074317932],[125,0.6468774080276489],[126,0.7582876682281494],[127,0.8696978688240051],[128,0.9811081290245056],[129,0.9129969477653503],[130,0.8082282543182373],[131,0.7034595608711243],[132,0.5986908674240112],[133,0.4939221739768982],[134,0.38915348052978516],[135,0.2843847870826721],[136,0.17961610853672028],[137,0.07484740763902664]],[[129,0.08700303733348846],[130,0.1917717307806015],[131,0.29654040932655334],[132,0.4013091027736664],[133,0.5060778260231018],[134,0.6108465194702148],[135,0.7156152129173279],[136,0.8203839063644409],[137,0.925152599811554],[138,0.9718623757362366],[139,0.8733391761779785],[140,0.7748159170150757],[141,0.6762927174568176],[142,0.5777694582939148],[143,0.47924622893333435],[144,0.3807229995727539],[145,0.28219977021217346],[146,0.18367654085159302],[147,0.08515331894159317]],[[138,0.02813761867582798],[139,0.12666085362434387],[140,0.22518408298492432],[141,0.32370731234550476],[142,0.4222305417060852],[143,0.5207537412643433],[144,0.6192770004272461],[145,0.7178001999855042],[146,0.816323459148407],[147,0.914846658706665],[148,0.9874271154403687],[149,0.8947769999504089],[150,0.8021268844604492],[151,0.7094768285751343],[152,0.6168267130851746],[153,0.5241765975952148],[154,0.4315265119075775],[155,0.3388764262199402],[156,0.24622631072998047],[157,0.15357622504234314],[158,0.06092612445354462]],[[148,0.012572907842695713],[149,0.10522300750017166],[150,0.1978731006383896],[151,0.2905232012271881],[152,0.38317328691482544],[153,0.47582340240478516],[154,0.5684735178947449],[155,0.6611235737800598],[156,0.7537736892700195],[157,0.8464238047599792],[158,0.9390738606452942],[159,0.970167338848114],[160,0.8830408453941345],[161,0.7959142923355103],[162,0.7087877988815308],[163,0.6216613054275513],[164,0.534534752368927],[165,0.4474082589149475],[166,0.36028173565864563],[167,0.27315524220466614],[168,0.18602871894836426],[169,0.09890220314264297],[170,0.01177569292485714]],[[159,0.029832663014531136],[160,0.11695917695760727],[161,0.20408569276332855],[162,0.29121220111846924],[163,0.3783387243747711],[164,0.4654652178287506],[165,0.5525917410850525],[166,0.639718234539032],[167,0.7268447875976562],[168,0.8139712810516357],[169,0.9010977745056152],[170,0.9882243275642395],[171,0.9291406869888306],[172,0.8472075462341309],[173,0.7652744650840759],[174,0.6833413243293762],[175,0.6014082431793213],[176,0.5194751024246216],[177,0.43754202127456665],[178,0.35560891032218933],[179,0.273675799369812],[180,0.1917426735162735],[181,0.10980957001447678],[182,0.027876460924744606]],[[171,0.07085933536291122],[172,0.15279245376586914],[173,0.23472554981708527],[174,0.3166586756706238],[175,0.3985917866230011],[176,0.4805248975753784],[177,0.5624579787254333],[178,0.6443911194801331],[179,0.726324200630188],[180,0.8082573413848877],[181,0.8901904225349426],[182,0.9721235632896423],[183,0.9491658806800842],[184,0.8721171617507935],[185,0.7950683832168579],[186,0.7180196642875671],[187,0.6409708857536316],[188,0.5639221668243408],[189,0.48687341809272766],[190,0.4098246693611145],[191,0.33277592062950134],[192,0.25572720170021057],[193,0.17867843806743622],[194,0.10162970423698425],[195,0.024580957368016243]],[[183,0.050834111869335175],[184,0.12788285315036774],[185,0.2049316018819809],[186,0.28198033571243286],[187,0.359029084444046],[188,0.4360778331756592],[189,0.51312655210495],[190,0.5901753306388855],[191,0.6672240495681763],[192,0.7442728281021118],[193,0.8213215470314026],[194,0.8983703255653381],[195,0.9754190444946289],[196,0.9506599307060242],[197,0.8782041668891907],[198,0.805748462677002],[199,0.7332926988601685],[200,0.6608369946479797],[201,0.588381290435791],[202,0.5159255266189575],[203,0.4434698224067688],[204,0.3710140883922577],[205,0.2985583543777466],[206,0.22610263526439667],[207,0.15364690124988556],[208,0.08119117468595505],[209,0.008735443465411663]],[[196,0.04934008792042732],[197,0.12179581820964813],[198,0.19425153732299805],[199,0.26670727133750916],[200,0.33916300535202026],[201,0.41161873936653137],[202,0.4840744435787201],[203,0.5565301775932312],[204,0.6289859414100647],[205,0.7014416456222534],[206,0.7738973498344421],[207,0.8463531136512756],[208,0.9188088178634644],[209,0.9912645816802979],[210,0.9400784373283386],[211,0.8719422817230225],[212,0.8038060665130615],[213,0.7356698513031006],[214,0.6675336360931396],[215,0.5993974208831787],[216,0.5312612056732178],[217,0.46312499046325684],[218,0.3949888050556183],[219,0.32685258984565735],[220,0.2587163746356964],[221,0.19058017432689667],[222,0.12244395911693573],[223,0.05430775135755539]],[[210,0.05992153659462929],[211,0.12805774807929993],[212,0.19619394838809967],[213,0.2643301486968994],[214,0.33246636390686035],[215,0.4006025791168213],[216,0.4687387943267822],[217,0.5368750095367432],[218,0.6050112247467041],[219,0.673147439956665],[220,0.7412835955619812],[221,0.8094198107719421],[222,0.8775560259819031],[223,0.945692241191864],[224,0.9869958758354187],[225,0.9229211807250977],[226,0.8588465452194214],[227,0.7947719097137451],[228,0.7306972742080688],[229,0.6666226387023926],[230,0.6025479435920715],[231,0.5384733080863953],[232,0.474398672580719],[233,0.4103240370750427],[234,0.34624937176704407],[235,0.2821747362613678],[236,0.21810008585453033],[237,0.15402543544769287],[238,0.089950792491436],[239,0.02587614580988884]],[[224,0.013004150241613388],[225,0.07707879692316055],[226,0.14115343987941742],[227,0.20522809028625488],[228,0.26930272579193115],[229,0.3333773910999298],[230,0.3974520266056061],[231,0.46152669191360474],[232,0.525601327419281],[233,0.5896759629249573],[234,0.6537505984306335],[235,0.7178252935409546],[236,0.7818999290466309],[237,0.8459745645523071],[238,0.9100492000579834],[239,0.9741238355636597],[240,0.9640786051750183],[241,0.9038235545158386],[242,0.8435685038566589],[243,0.783313512802124],[244,0.7230584621429443],[245,0.6628034114837646],[246,0.6025484204292297],[247,0.54229336977005],[248,0.48203834891319275],[249,0.42178332805633545],[250,0.36152830719947815],[251,0.30127325654029846],[252,0.24101823568344116],[253,0.18076319992542267],[254,0.12050817906856537],[255,0.06025314703583717]]];

// ----- Causal biquad SOS cascade (stateful, streaming) -------------------
//
// Direct Form II Transposed per section:
//     y  = b0*x + s1
//     s1 = b1*x + s2 - a1*y
//     s2 = b2*x      - a2*y
// State (s1, s2) retained across calls so chunk-by-chunk filtering is
// identical to filtering the concatenated stream in one shot (LTI). On the
// first chunk each stage is seeded with `zi * (stage's first input sample)`,
// matching scipy.signal.sosfilt(sos, x, zi=sosfilt_zi*x[0]).

export class BiquadCascade {
  private readonly stages: Array<{
    sections: HeedFilterSection[];
    zi: Array<readonly [number, number]>;
    s1: Float64Array;
    s2: Float64Array;
    inited: boolean;
  }>;

  constructor(filters: HeedFilterStage[]) {
    this.stages = filters.map((f) => ({
      sections: f.sections,
      zi: f.zi,
      s1: new Float64Array(f.sections.length),
      s2: new Float64Array(f.sections.length),
      inited: false,
    }));
  }

  reset(): void {
    for (const st of this.stages) {
      st.s1.fill(0);
      st.s2.fill(0);
      st.inited = false;
    }
  }

  /** Filter x[0..len) in place, retaining state across calls. */
  process(x: Float64Array, len: number): void {
    if (len === 0) return;
    for (const st of this.stages) {
      const secs = st.sections;
      if (!st.inited) {
        const x0 = x[0]; // first input sample seen by THIS stage
        for (let s = 0; s < secs.length; s++) {
          st.s1[s] = st.zi[s][0] * x0;
          st.s2[s] = st.zi[s][1] * x0;
        }
        st.inited = true;
      }
      for (let s = 0; s < secs.length; s++) {
        const sec = secs[s];
        const { b0, b1, b2, a1, a2 } = sec;
        let s1 = st.s1[s];
        let s2 = st.s2[s];
        for (let i = 0; i < len; i++) {
          const xi = x[i];
          const y = b0 * xi + s1;
          s1 = b1 * xi + s2 - a1 * y;
          s2 = b2 * xi - a2 * y;
          x[i] = y;
        }
        st.s1[s] = s1;
        st.s2[s] = s2;
      }
    }
  }
}

// ----- Analysis window: 400-sample Hann centred in the 512-point frame ---

const WINDOW = (() => {
  const w = new Float64Array(HEED_N_FFT);
  const off = (HEED_N_FFT - HEED_WIN_LENGTH) >> 1; // 56 — torch centres win_length in n_fft
  for (let n = 0; n < HEED_WIN_LENGTH; n++) w[off + n] = HEED_HANN_WINDOW[n];
  return w;
})();

// ----- Radix-2 FFT (N = 512, power of two) --------------------------------
//
// In-place iterative Cooley-Tukey (decimation-in-time). Forward transform
// (exp(-2πi kn/N)), unnormalised — matches torch.stft's convention.

const FFT_LOG2 = Math.round(Math.log2(HEED_N_FFT));
const FFT_REV = (() => {
  const r = new Uint16Array(HEED_N_FFT);
  for (let i = 0; i < HEED_N_FFT; i++) {
    let x = i;
    let y = 0;
    for (let j = 0; j < FFT_LOG2; j++) {
      y = (y << 1) | (x & 1);
      x >>= 1;
    }
    r[i] = y;
  }
  return r;
})();
const FFT_COS = new Float64Array(HEED_N_FFT >> 1);
const FFT_SIN = new Float64Array(HEED_N_FFT >> 1);
for (let k = 0; k < HEED_N_FFT >> 1; k++) {
  const a = (-2 * Math.PI * k) / HEED_N_FFT;
  FFT_COS[k] = Math.cos(a);
  FFT_SIN[k] = Math.sin(a);
}

function fftRadix2(re: Float64Array, im: Float64Array): void {
  const N = HEED_N_FFT;
  const rev = FFT_REV;
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const step = (N / len) | 0;
    for (let i = 0; i < N; i += len) {
      let tw = 0;
      for (let k = 0; k < half; k++) {
        const wr = FFT_COS[tw];
        const wi = FFT_SIN[tw];
        const a = i + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        tw += step;
      }
    }
  }
}

/** Sigmoid — the model outputs a raw logit; the 0.75 threshold is on the probability. */
export function sigmoid(logit: number): number {
  return 1 / (1 + Math.exp(-logit));
}

/**
 * Peak-normalise scale factor for a window whose peak absolute value is
 * `peak`: scale so the peak lands at -3 dBFS. Matches Python
 * `heed.audio.peak_normalize` — peak < 1e-6 returns the audio unscaled.
 */
export function peakNormalizeScale(peak: number): number {
  if (peak < 1e-6) return 1;
  return HEED_PEAK_TARGET_LINEAR / peak;
}

/** Return a peak-normalised copy of `audio` (target -3 dBFS; no-op when peak < 1e-6). */
export function peakNormalize(audio: Float32Array): Float32Array {
  let peak = 0;
  for (let i = 0; i < audio.length; i++) {
    const a = Math.abs(audio[i]);
    if (a > peak) peak = a;
  }
  const scale = peakNormalizeScale(peak);
  if (scale === 1) return audio.slice();
  const out = new Float32Array(audio.length);
  for (let i = 0; i < audio.length; i++) out[i] = audio[i] * scale;
  return out;
}

export interface EnergyGateResult {
  pass: boolean;
  rmsDbfs: number;
  bandFrac: number;
}

/**
 * RMS + voice-band power gate — the reference JS time-domain approximation
 * from `wakeword.js` (one-pole low-pass, aLp = 0.936, ~7 kHz upper bound;
 * the 100 Hz lower bound is already enforced by the biquad high-pass that
 * produced `filtered`). Runs on the FILTERED 1-second window.
 * Skips the model when the audio is silent (RMS < -55 dBFS) or
 * non-speech-shaped (voice-band power fraction < 0.15).
 */
export function heedEnergyGate(
  filtered: ArrayLike<number>,
  rmsThresholdDbfs: number = HEED_ENERGY_RMS_DBFS,
  voiceFracMin: number = HEED_VOICE_BAND_MIN_FRACTION,
): EnergyGateResult {
  let sumSq = 0;
  for (let i = 0; i < filtered.length; i++) sumSq += filtered[i] * filtered[i];
  const rms = Math.sqrt(sumSq / filtered.length);
  const rmsDbfs = rms < 1e-9 ? -Infinity : 20 * Math.log10(rms);
  if (rmsDbfs < rmsThresholdDbfs) return { pass: false, rmsDbfs, bandFrac: 0 };

  // Voice-band power fraction: one-pole low-pass at ~7 kHz drops mic hiss;
  // in-band POWER fraction (band energy / total energy) — matches
  // heed.gate's |FFT|^2 band ratio and its 0.15 threshold.
  const aLp = 0.936; // 1 - exp(-2*pi*7000/16000)
  let yLp = 0;
  let bandSumSq = 0;
  for (let i = 0; i < filtered.length; i++) {
    yLp = yLp + aLp * (filtered[i] - yLp);
    bandSumSq += yLp * yLp;
  }
  const bandFrac = bandSumSq / (sumSq + 1e-12);
  return { pass: bandFrac >= voiceFracMin, rmsDbfs, bandFrac };
}

/**
 * Modulation feature with a PARAMETERISED active-frame threshold
 * (ULTIMATE MASTER, Stream S2/S3 — VAD live-apply).
 *
 * This is `computeD2Modulation` from `d2-pregate.ts` with the active
 * threshold as a parameter instead of the frozen `D2_ACTIVE_RMS_DBFS
 * = -42`. The Heed adapter calls it only when the live VAD config
 * (`vad.d2ActiveRmsDbfs`, via `setVadConfig`) differs from −42; at
 * −42 it must return exactly what `computeD2Modulation` returns
 * (pinned by test). The D2 fail-closed rule is unchanged: fewer than
 * 3 active frames -> mod = 0.0. `D2_MIN_ACTIVE_FRAMES = 3` stays a
 * constant, never a setting.
 *
 * Measured (Stream 2): the active threshold is flat −48…−36 (28/28
 * TP); first loss at −30 (joe-quiet), cliff at −18 (15/28). The
 * shipped VAD Sensitivity control maps inside the flat region only
 * (active −45…−39 — see `vadSensitivityToThresholds` in
 * `modules/audio/vad.ts`).
 */
export function computeModulationForActiveThreshold(
  filteredWindow: ArrayLike<number>,
  activeRmsDbfs: number,
): { modStdActiveDb: number; nActive: number } {
  const FRAMES_PER_WINDOW = 100;
  const FRAME_SAMPLES = 160;
  const MIN_ACTIVE_FRAMES = 3;
  const frameDb = new Float64Array(FRAMES_PER_WINDOW);
  let nActive = 0;
  for (let f = 0; f < FRAMES_PER_WINDOW; f++) {
    const base = f * FRAME_SAMPLES;
    let sumSq = 0;
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const v = filteredWindow[base + i] ?? 0;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / FRAME_SAMPLES + 1e-18);
    const db = 20 * Math.log10(rms);
    frameDb[f] = db;
    if (db > activeRmsDbfs) nActive++;
  }
  if (nActive < MIN_ACTIVE_FRAMES) return { modStdActiveDb: 0, nActive };
  let mean = 0;
  for (let f = 0; f < FRAMES_PER_WINDOW; f++) {
    if (frameDb[f] > activeRmsDbfs) mean += frameDb[f];
  }
  mean /= nActive;
  let varSum = 0;
  for (let f = 0; f < FRAMES_PER_WINDOW; f++) {
    if (frameDb[f] > activeRmsDbfs) {
      const d = frameDb[f] - mean;
      varSum += d * d;
    }
  }
  return { modStdActiveDb: Math.sqrt(varSum / nActive), nActive };
}

// ----- Streaming preprocessor --------------------------------------------

/**
 * Pushes audio chunks through the causal HPF + STFT + mel + CMN. Emits the
 * current (40 × 101) log-mel tensor as a Float32Array of length 4040, laid
 * out bin-major ([bin0_frame0..bin0_frame100, bin1_frame0, …]) — i.e. ONNX
 * channels-first shape [1, 40, 101].
 *
 * Usage: call `ingest(chunk)` for every chunk to keep the filter + buffer
 * continuous (cheap), then `computeMel()` when you actually want features
 * (e.g. only when the energy gate passes). `step(chunk)` does both.
 */
export class StreamingPreprocessor {
  readonly cascade: BiquadCascade;
  /** The filtered 1-s ring buffer (read-only view for the energy gate). */
  readonly filteredBuffer: Float32Array;
  /** Mel ring buffer, bin-major. Internal; exposed for tests only. */
  readonly melBuffer: Float32Array;
  /**
   * Mean power spectrum (257 bins) of the window's first 100 STFT
   * frames, from the most recent `computeMelWithSpectrum()` call — the
   * spectrum the D2 pre-gate's flatness feature is computed from. A
   * fresh copy each read; all zeros before the first computation.
   */
  get meanPowerSpectrum(): Float64Array {
    return this._lastMeanPowerSpectrum.slice();
  }

  private pendingSamples = 0;
  /** Total samples ingested since reset — absolute stream position. */
  private totalIngested = 0;
  private readonly _re = new Float64Array(HEED_N_FFT);
  private readonly _im = new Float64Array(HEED_N_FFT);
  private readonly _output = new Float32Array(HEED_N_MELS * HEED_N_FRAMES);
  private _filtTmp = new Float64Array(HEED_WINDOW_SAMPLES);
  private readonly _frameMelPower = new Float64Array(HEED_N_MELS);
  private readonly _frameSpec = new Float64Array(HEED_N_BINS);
  private readonly _lastMeanPowerSpectrum = new Float64Array(HEED_N_BINS);
  /**
   * Incremental STFT cache: absolute frame-centre sample -> per-frame
   * UNSCALED mel power (40) + power spectrum (257). Only interior
   * frames whose whole 512-sample span is inside the ingested stream
   * are cached (their samples can never change); edge frames are
   * recomputed every tick. Bounded (oldest evicted past the cap) so a
   * long session cannot grow it without limit.
   */
  private readonly _frameCache = new Map<
    number,
    { melPower: Float64Array; spec: Float32Array }
  >();
  private static readonly FRAME_CACHE_MAX = 192;

  constructor() {
    this.cascade = new BiquadCascade([
      HEED_FILTERS.hpf_100,
      HEED_FILTERS.notch_50,
      HEED_FILTERS.notch_60,
    ]);
    this.filteredBuffer = new Float32Array(HEED_WINDOW_SAMPLES);
    this.melBuffer = new Float32Array(HEED_N_MELS * HEED_N_FRAMES);
  }

  reset(): void {
    this.cascade.reset();
    this.filteredBuffer.fill(0);
    this.melBuffer.fill(0);
    this.pendingSamples = 0;
    this.totalIngested = 0;
    this._frameCache.clear();
    this._lastMeanPowerSpectrum.fill(0);
  }

  /**
   * Filter new audio (causal, stateful) and append to the 1-s ring buffer.
   * Cheap (O(new samples)); safe to call on every chunk including silence
   * so the filter state and buffer stay continuous.
   */
  ingest(audioChunk: ArrayLike<number>): void {
    const n = audioChunk.length;
    if (n === 0) return;
    this.totalIngested += n;
    if (this._filtTmp.length < n) this._filtTmp = new Float64Array(n);
    const tmp = this._filtTmp;
    for (let i = 0; i < n; i++) tmp[i] = audioChunk[i];
    this.cascade.process(tmp, n); // causal filter in place, retains state

    const fb = this.filteredBuffer;
    if (n >= HEED_WINDOW_SAMPLES) {
      const start = n - HEED_WINDOW_SAMPLES;
      for (let i = 0; i < HEED_WINDOW_SAMPLES; i++) fb[i] = tmp[start + i];
      this.pendingSamples = HEED_WINDOW_SAMPLES;
    } else {
      fb.copyWithin(0, n);
      for (let i = 0; i < n; i++) fb[HEED_WINDOW_SAMPLES - n + i] = tmp[i];
      this.pendingSamples = Math.min(HEED_WINDOW_SAMPLES, this.pendingSamples + n);
    }
  }

  /**
   * Compute the (40 × 101) log-mel for the current filtered window, with
   * CMN — and, from the SAME single STFT pass, the mean power spectrum
   * over the window's first 100 frames (the spectrum the D2 pre-gate's
   * flatness feature needs). The mel output is identical to the old
   * from-scratch computation (see the module header); the spectrum is
   * unscaled, which the flatness ratio does not depend on (it is
   * scale-invariant). Returns a fresh Float32Array each call (the caller
   * may hand it to ONNX without it being overwritten by the next call).
   * Only ~10 new frames + the 4 window-edge frames are FFT'd per tick;
   * the rest are reused from the frame cache.
   */
  computeMelWithSpectrum(): { mel: Float32Array; meanPowerSpectrum: Float64Array } {
    this.pendingSamples = 0;
    // Peak-normalise scale for this window (no-op under CMN except at the
    // log clamp floor; applied to match Python prepare_clip exactly).
    let peak = 0;
    for (let i = 0; i < HEED_WINDOW_SAMPLES; i++) {
      const a = Math.abs(this.filteredBuffer[i]);
      if (a > peak) peak = a;
    }
    const scale = peakNormalizeScale(peak);
    const scaleSq = scale * scale;
    const windowStartAbs = this.totalIngested - HEED_WINDOW_SAMPLES;
    const meanSpec = this._lastMeanPowerSpectrum;
    meanSpec.fill(0);
    const mb = this.melBuffer;
    for (let i = 0; i < HEED_N_FRAMES; i++) {
      const centreAbs = windowStartAbs + i * HEED_HOP;
      // Interior frames whose whole span is inside the ingested stream
      // are stream content, not window padding — cacheable by centre.
      const cacheable = i >= 2 && i <= HEED_N_FRAMES - 3 && centreAbs >= HEED_N_FFT / 2;
      let melPower: Float64Array;
      let spec: ArrayLike<number>;
      const cached = cacheable ? this._frameCache.get(centreAbs) : undefined;
      if (cached) {
        melPower = cached.melPower;
        spec = cached.spec;
      } else {
        this._computeFrameUnscaled(i, this._frameMelPower, this._frameSpec);
        melPower = this._frameMelPower;
        spec = this._frameSpec;
        if (cacheable) {
          if (this._frameCache.size >= StreamingPreprocessor.FRAME_CACHE_MAX) {
            const oldest = this._frameCache.keys().next().value;
            if (oldest !== undefined) this._frameCache.delete(oldest);
          }
          this._frameCache.set(centreAbs, {
            melPower: this._frameMelPower.slice(),
            spec: Float32Array.from(this._frameSpec),
          });
        }
      }
      for (let mi = 0; mi < HEED_N_MELS; mi++) {
        const acc = scaleSq * melPower[mi];
        mb[mi * HEED_N_FRAMES + i] = Math.log(acc > 1e-9 ? acc : 1e-9);
      }
      // The D2 flatness feature uses the 100 frames with centres in
      // [window start, window end); the model's 101st frame (centred on
      // the window end) is excluded, matching the offline evaluation.
      if (i < HEED_N_FRAMES - 1) {
        for (let k = 0; k < HEED_N_BINS; k++) meanSpec[k] += spec[k];
      }
    }
    for (let k = 0; k < HEED_N_BINS; k++) meanSpec[k] /= HEED_N_FRAMES - 1;
    return { mel: this._cmnAndEmit(), meanPowerSpectrum: meanSpec.slice() };
  }

  /**
   * Compute the (40 × 101) log-mel for the current filtered window, with
   * CMN. Returns a fresh Float32Array each call (the caller may hand it
   * to ONNX without it being overwritten by the next call). Prefer
   * `computeMelWithSpectrum()` when the D2 gate also needs the spectrum
   * — it computes the same mel from the same single pass.
   */
  computeMel(): Float32Array {
    return this.computeMelWithSpectrum().mel;
  }

  /** ingest + computeMel in one call (used by the verify harness). */
  step(audioChunk: ArrayLike<number>): Float32Array {
    this.ingest(audioChunk);
    return this.computeMel();
  }

  /**
   * Compute the UNSCALED mel power (40) and power spectrum (257) for
   * frame index i, from the current filtered window. Frame i spans
   * filteredBuffer[i*HOP - N_FFT/2, i*HOP + N_FFT/2) with reflect
   * padding at the buffer edges (matches torch.stft center=True,
   * pad_mode='reflect'). Peak normalisation is NOT applied here: the
   * caller applies scale^2 in the log domain, which is the same value
   * up to float rounding because the FFT is linear. `melPower` and
   * `spec` are scratch outputs (overwritten on the next call).
   */
  private _computeFrameUnscaled(i: number, melPower: Float64Array, spec: Float64Array): void {
    const lo = i * HEED_HOP - (HEED_N_FFT >> 1);
    const fb = this.filteredBuffer;
    const re = this._re;
    const im = this._im;
    const win = WINDOW;
    for (let n = 0; n < HEED_N_FFT; n++) {
      let s = lo + n;
      if (s < 0) s = -s; // reflect around 0 (no edge repeat)
      else if (s >= HEED_WINDOW_SAMPLES) s = 2 * (HEED_WINDOW_SAMPLES - 1) - s;
      if (s < 0) s = 0;
      else if (s >= HEED_WINDOW_SAMPLES) s = HEED_WINDOW_SAMPLES - 1;
      re[n] = fb[s] * win[n];
      im[n] = 0;
    }
    fftRadix2(re, im);

    for (let k = 0; k < HEED_N_BINS; k++) {
      const ar = re[k];
      const ai = im[k];
      spec[k] = ar * ar + ai * ai; // power
    }

    for (let mi = 0; mi < HEED_N_MELS; mi++) {
      let acc = 0;
      const sparse = HEED_MEL_FB_SPARSE[mi];
      for (let p = 0; p < sparse.length; p++) acc += sparse[p][1] * spec[sparse[p][0]];
      melPower[mi] = acc;
    }
  }

  /** CMN per mel bin across the 101 frames, emit channels-first (fresh copy). */
  private _cmnAndEmit(): Float32Array {
    const mb = this.melBuffer;
    const out = this._output;
    for (let mi = 0; mi < HEED_N_MELS; mi++) {
      const base = mi * HEED_N_FRAMES;
      let sum = 0;
      for (let f = 0; f < HEED_N_FRAMES; f++) sum += mb[base + f];
      const mean = sum / HEED_N_FRAMES;
      for (let f = 0; f < HEED_N_FRAMES; f++) out[base + f] = mb[base + f] - mean;
    }
    return out.slice();
  }
}
