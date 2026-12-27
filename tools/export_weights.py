# Unpacks the upstream scikit-learn model into plain arrays for build_model.mjs.
# Usage: python export_weights.py v3_r1_bow.joblib OUT_DIR   (OUT_DIR must exist)
# A .joblib file is a pickle and can run code when loaded, so only the types listed in OK are allowed.
import lzma,io,json,sys,warnings,pickle,numpy as np
warnings.simplefilter('ignore')
import joblib.numpy_pickle as jp
b=lzma.open(sys.argv[1]).read(); out=sys.argv[2]
OK={'sklearn.pipeline.Pipeline','sklearn.pipeline.FeatureUnion','sklearn.feature_extraction.text.TfidfVectorizer','sklearn.feature_extraction.text.TfidfTransformer','sklearn.linear_model._logistic.LogisticRegression','joblib.numpy_pickle.NumpyArrayWrapper','numpy.ndarray','numpy.dtype','numpy.float64','numpy.float32','numpy.int64','numpy.core.multiarray.scalar','numpy._core.multiarray.scalar','scipy.sparse._dia.dia_matrix'}
seen=set()
class U(jp.NumpyUnpickler):
    def find_class(self,m,n):
        q=f'{m}.{n}'; seen.add(q)
        if q not in OK: raise RuntimeError('blocked '+q)
        return super().find_class(m.replace('numpy._core','numpy.core'),n)
class P:  # object arrays would bypass the allowlist
    def __getattr__(s,k): return getattr(pickle,k)
    def load(s,*a,**k): raise RuntimeError('object array blocked')
jp.pickle=P()
f=io.BytesIO(b)
import inspect
sig=inspect.signature(jp.NumpyUnpickler.__init__).parameters
kw={'ensure_native_byte_order':True} if 'ensure_native_byte_order' in sig else {}
pipe=U('m',f,**kw).load()
print(seen)
fu,clf=pipe.steps[0][1],pipe.steps[-1][1]
coef=clf.coef_[0]; print(coef.shape,coef.dtype,clf.intercept_,clf.classes_)
off=0
for name,v in fu.transformer_list:
    voc=v.vocabulary_; n=len(voc); idf=np.asarray(v.idf_,dtype=np.float64)
    print(name,n,v.norm,v.token_pattern,v.lowercase,v.sublinear_tf,v.stop_words,'idf',idf.min(),idf.max())
    terms=[None]*n
    for t,i in voc.items(): terms[int(i)]=t
    json.dump(terms,open(f'{out}/{name}.json','w'))
    idf.astype('<f8').tofile(f'{out}/{name}.idf'); coef[off:off+n].astype('<f8').tofile(f'{out}/{name}.coef'); off+=n
print(off,'coef range',coef.min(),coef.max(),'zero',(coef==0).sum())
json.dump({'intercept':float(clf.intercept_[0])},open(f'{out}/i.json','w'))
import joblib; joblib.dump(pipe,f'{out}/trusted.joblib')
