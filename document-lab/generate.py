from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
samples={
'policy-schedule.pdf':['POLICY SCHEDULE | FICTIONAL SAMPLE','Policy reference: DEMO-POL-001','Insured reference: DEMO-PERSON-A','Beneficiary reference: DEMO-BEN-A','Benefit amount ZAR: 25000.00','Inception date: 2026-06-01'],
'claim-form.pdf':['CLAIM FORM | FICTIONAL SAMPLE','Claim reference: DEMO-CLM-001','Policy reference: DEMO-POL-001','Insured reference: DEMO-PERSON-A','Beneficiary reference: DEMO-BEN-A','Requested amount ZAR: 25000.00','Claim date: 2026-10-20','Bank reference: DEMO-BANK-A'],
'payment-advice.pdf':['PAYMENT ADVICE | FICTIONAL SAMPLE','Claim reference: DEMO-CLM-001','Policy reference: DEMO-POL-001','Paid amount ZAR: 25000.00','Payment date: 2026-10-22','Bank reference: DEMO-BANK-B','Payment reference: DEMO-PAY-001']}
for name,lines in samples.items():
 c=canvas.Canvas('samples/'+name,pagesize=A4);c.setFont('Helvetica-Bold',14);c.drawString(40,800,lines[0]);c.setFont('Helvetica',12)
 for i,line in enumerate(lines[1:]):c.drawString(40,760-i*34,line)
 c.setFont('Helvetica',9);c.drawString(40,45,'Fictional practice record. Not an insurer form, real identity or bank account.');c.save()
