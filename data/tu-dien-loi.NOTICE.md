# Lõi từ điển offline của Nhịp: nguồn và giấy phép

Tệp `data/tu-dien-loi.js` do `tools/dict-build.mjs` dựng từ các nguồn mở dưới đây (đã chỉnh sửa: lọc theo danh sách
lemma, rút gọn định nghĩa, đổi phiên âm sang quy ước kiểu Oxford Learner's). Hình dữ liệu: `tools/lib/dict-core.mjs`.
Vì có phần lấy từ Octanove (CC BY-SA 4.0), tệp dữ liệu này phân phối theo **CC BY-SA 4.0**
(https://creativecommons.org/licenses/by-sa/4.0/), kèm các thông báo của từng nguồn bên dưới. Mã của Nhịp giữ giấy phép
riêng của nó. Dữ liệu chỉ là lớp tham khảo: nghĩa, ví dụ của giáo viên vẫn là của tài liệu lớp.

## Số đếm

- Lemma: 11990 (trong đó 4 từ chỉ có trong `content/`, chỉ content/examples/)
- Có từ loại: 11886 · dạng biến đổi: 8474 (không đếm được: 1020) · họ từ: 6813
- Đồng nghĩa: 8308 · trái nghĩa: 2044 · định nghĩa: 11543 · ví dụ: 7237
- Mức CEFR: 8833 · hạng Google Books: 7848 · phiên âm Mỹ (CMUdict): 11359 · phiên âm Anh (Britfone): 8275

## Nguồn

- **Open English WordNet 2024 (WNDB)** 2024. Giấy phép: CC BY 4.0. https://github.com/globalwordnet/english-wordnet. Tệp: `data.noun` SHA-256 `5990ee450351d43350c88ea6098ad8b8b679f9f6177e8a2e2a66f5f342f0f0e4`; `data.verb` SHA-256 `dcea774f9a341bcb08226d2beb008732d9c2b1ee6e0aeb86045ed53831963cc7`; `data.adj` SHA-256 `4460a8aa3cc10965f4ba9c447f9b6ad95a7d7fa77d876d3e3f54f1b852ef4b82`; `data.adv` SHA-256 `8b1a1643766d486724b6fdba677de5709f115fc7113af793c7ba419f92600e70`; `index.sense` SHA-256 `8f6c4b206303598c71cdd2c2304b5d4396895b869e35354b1ae3b85b7061b07c`; `cntlist` SHA-256 `2694cf6c60234cb5b997c5d02ce50663a73b3ad204afc59644d32451dd24fbf2`.
- **2of12id (Alt12Dicts, Alan Beale; gói của Kevin Atkinson)** 2020.12.07. Giấy phép: thông báo bản quyền AGID (tự do, giữ thông báo). http://wordlist.aspell.net/. Tệp: `2of12id.txt` SHA-256 `3e433be47fa0fbb79acd785a65e49b9ebbe9521a2da0bd1631f89658c5a99421`.
- **AGID, Automatically Generated Inflection Database (Kevin Atkinson)** rev. 4. Giấy phép: tự do, giữ thông báo bản quyền. http://wordlist.aspell.net/other/. Tệp: `agid-infl.txt` SHA-256 `df0c8f6edd4193d823abfad9e4ff6f42b4526211516649e1c73d4533aef749fa`.
- **CMU Pronouncing Dictionary** cmusphinx/cmudict master. Giấy phép: BSD 2 điều khoản. https://github.com/cmusphinx/cmudict. Tệp: `cmudict.dict` SHA-256 `81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22`.
- **Britfone (Jose Llarena)** 3.0.1. Giấy phép: MIT. https://github.com/JoseLlarena/Britfone. Tệp: `britfone.main.3.0.1.csv` SHA-256 `59f197e98520856d1cc88e380beb54e4314d8712efc4d588b6778819c502d920`.
- **CEFR-J Wordlist (Tono Laboratory, TUFS; qua Open Language Profiles)** 1.5. Giấy phép: dùng tự do (cả thương mại), phải trích dẫn. https://github.com/openlanguageprofiles/olp-en-cefrj. Tệp: `cefrj-vocabulary-profile-1.5.csv` SHA-256 `b0dd3c635f1c9a4fdf1490c7e5b7c48e8bbe55b652ad0c9860a95f98e10ae498`.
- **Octanove Vocabulary Profile C1/C2 (Octanove Labs)** 1.0. Giấy phép: CC BY-SA 4.0. https://github.com/openlanguageprofiles/olp-en-cefrj. Tệp: `octanove-vocabulary-profile-c1c2-1.0.csv` SHA-256 `18c33a407f2f89f7b8de9671c6d45fe3ea0bce45e7d2d7dcaab48d73e0f7b380`.
- **Google Books Ngram, 1-gram tiếng Anh, 10.000 từ đầu (orgtre/google-books-ngram-frequency)** v3 (2020). Giấy phép: CC BY 3.0 (Google Books Ngram). https://github.com/orgtre/google-books-ngram-frequency. Tệp: `1grams_english.csv` SHA-256 `f7f63aa08f0bb2f7f654cddff3a7ced4968b27887b2c0e7cd4b4d108221e197d`.
- **TOEIC Service List (TSL)** 1.2. Giấy phép: CC BY-SA 4.0. https://www.newgeneralservicelist.com/toeic-service-list. Tệp: `TSL_12_stats.csv` SHA-256 `2259df25a1077b04067ef0c0e9e4c98b46c91e4d539741dfaceba88651ff486d`.
- **New General Service List (NGSL)** 1.2. Giấy phép: CC BY 3.0. https://www.newgeneralservicelist.com/new-general-service-list. Tệp: `NGSL_12_stats.csv` SHA-256 `2098bab8955a120a9766c6282a51d7d578c6cb0a7d946600d2ffb73ba25a0b44`.
- **Business Service List (BSL)** 1.2. Giấy phép: CC BY-SA 4.0. https://www.newgeneralservicelist.com/business-service-list. Tệp: `BSL_120_stats.csv` SHA-256 `45055265eb4e74c65f5d26edabbc1a0da38c45bbb924cd9bd01fd391b74ff157`.
- **New Academic Word List (NAWL)** 1.2. Giấy phép: CC BY-SA 4.0. https://www.newgeneralservicelist.com/nawl-new-academic-word-list. Tệp: `NAWL_12_stats.csv` SHA-256 `4c99a9512730496fb19b7fbdd69831a1333ac3dd5f10cafb71487dd03c8f41f0`.

## Trích dẫn và thông báo bắt buộc

**Open English WordNet** (CC BY 4.0): McCrae, J. P., Rademaker, A., Bond, F., Rudnicka, E., Fellbaum, C. (2019).
English WordNet 2019 – An Open-Source WordNet for English. Bản 2024, https://en-word.net/. Dựa trên Princeton WordNet 3.0
(© Princeton University). Đã chỉnh sửa: chọn lọc, rút gọn định nghĩa và ví dụ.

**CEFR-J Wordlist**: The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign Studies.
Retrieved from http://www.cefr-j.org/download.html (qua https://github.com/openlanguageprofiles/olp-en-cefrj).

**Octanove Vocabulary Profile C1/C2** 1.0, Octanove Labs, CC BY-SA 4.0.

**Google Books Ngram**: Google Books Ngram Viewer, http://books.google.com/ngrams, dữ liệu CC BY 3.0; danh sách 1-gram
đã lọc của orgtre/google-books-ngram-frequency.

**AGID và 2of12id** (Kevin Atkinson; 2of12id của Alan Beale, cùng bản quyền AGID):

```
COPYRIGHT AND SOURCE:

The final product is under the following copyright, as well as any
copyrights mentioned below.

  Copyright 2000-2003 by Kevin Atkinson

  Permission to use, copy, modify, distribute and sell this database,
  the associated scripts, the output created form the scripts and its
  documentation for any purpose is hereby granted without fee,
  provided that the above copyright notice appears in all copies and
  that both that copyright notice and this permission notice appear in
  supporting documentation. Kevin Atkinson makes no representations
  about the suitability of this array for any purpose. It is provided
  "as is" without express or implied warranty.

The part-of-speech database is taken from Alan Beale 2of12id 
and the WordNet database which is under the following copyright:

    This software and database is being provided to you, the LICENSEE, by
    Princeton University under the following license.  By obtaining, using  
    and/or copying this software and database, you agree that you have  
    read, understood, and will comply with these terms and conditions.:  
  
    Permission to use, copy, modify and distribute this software and
    database and its documentation for any purpose and without fee or
    royalty is hereby granted, provided that you agree to comply with  
    the following copyright notice and statements, including the disclaimer,  
    and that the same appear on ALL copies of the software, database and  
    documentation, including modifications that you make for internal  
    use or for distribution.  
  
    WordNet 1.6 Copyright 1997 by Princeton University.  All rights reserved.  
  
    THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON  
    UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR  
    IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON  
    UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-  
    ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE  
    OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT  
    INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR  
    OTHER RIGHTS.
  
    The name of Princeton University or Princeton may not be used in  
    advertising or publicity pertaining to distribution of the software  
    and/or database.  Title to copyright in this software, database and  
    any associated documentation shall at all times remain with  
    Princeton University and LICENSEE agrees to preserve same.  

Alan Beale 2of12id.txt is indirectly derived from the Moby part-of-speech
database and the WordNet database.  The Moby part-of-speech is in the
public domain:

    The Moby lexicon project is complete and has
    been place into the public domain. Use, sell,
    rework, excerpt and use in any way on any platform.
    
    Placing this material on internal or public servers is
    also encouraged. The compiler is not aware of any
    export restrictions so freely distribute world-wide.
    
    You can verify the public domain status by contacting
    
    Grady Ward
    3449 Martha Ct.
    Arcata, CA  95521-4884
    
    grady@netcom.com
    grady@northcoast.com
```

**CMU Pronouncing Dictionary**:

```
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

**Britfone**:

```
## MIT License (MIT)

Copyright (c) 2017 by Jose Llarena

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
